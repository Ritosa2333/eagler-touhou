// WebGL2 GPU 实例化渲染管线：C++ 线性实例缓冲零拷贝直传、SDF 圆环、GL 状态与 Uniform 缓存、支持低延迟画布与单图集文本。
const INSTANCE_STRIDE = 52; // bytes: 13 * 4
const FREE_VERT_STRIDE = 40; // bytes: 10 * 4
const TEXT_CMD_STRIDE = 52; // bytes: 13 * 4
const BATCH_STRIDE = 28; // bytes: 7 * 4

export const rgb = value => [(value >>> 16 & 255) / 255, (value >>> 8 & 255) / 255, (value & 255) / 255, 1];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const baseOpts = { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' };
    this.gl = canvas.getContext('webgl2', baseOpts) || canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true }) || canvas.getContext('webgl2');
    if (!this.gl) throw Error('海惠堂需要 WebGL 2');
    const gl = this.gl;

    const compileShader = (kind, source) => {
      const s = gl.createShader(kind);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      return s;
    };
    const linkProgram = (vsSrc, fsSrc) => {
      const p = gl.createProgram();
      gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc));
      gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
      return p;
    };

    // Instanced shader program (sprites, solid boxes, rotated lines, SDF circles, glyph atlas quads).
    this.instProgram = linkProgram(
      `#version 300 es
      layout(location=0) in vec2 aCorner;
      layout(location=1) in vec2 aPos;
      layout(location=2) in vec2 aSize;
      layout(location=3) in float aAngle;
      layout(location=4) in vec4 aUVRect;
      layout(location=5) in vec4 aColor;
      layout(location=6) in uint aMeta;
      layout(location=7) in vec2 aDelta;
      uniform float uExtra;
      out vec2 vTexCoord;
      out vec4 vColor;
      out vec2 vLocalPos;
      flat out uint vMeta;
      flat out float vRadius;
      void main(){
        uint kind=(aMeta>>1u)&7u;
        vec2 scaled=aCorner*aSize;
        vec2 pos=aPos+aDelta*uExtra;
        if(kind<2u&&aAngle!=0.0){
          float c=cos(aAngle),s=sin(aAngle);
          pos+=vec2(scaled.x*c-scaled.y*s,scaled.x*s+scaled.y*c);
        }else{
          pos+=scaled;
        }
        gl_Position=vec4(pos.x/320.0-1.0,1.0-pos.y/240.0,0.0,1.0);
        vTexCoord=aUVRect.xy+(aCorner+0.5)*aUVRect.zw;
        vColor=aColor;
        vLocalPos=scaled;
        vMeta=aMeta;
        vRadius=aAngle;
      }`,
      `#version 300 es
      precision mediump float;
      uniform sampler2D uImage;
      in vec2 vTexCoord;
      in vec4 vColor;
      in vec2 vLocalPos;
      flat in uint vMeta;
      flat in float vRadius;
      out vec4 outputColor;
      void main(){
        uint kind=(vMeta>>1u)&7u;
        if(kind==1u){
          outputColor=vColor;
          return;
        }
        if(kind>=2u){
          float d=length(vLocalPos);
          float r=max(vRadius,0.5);
          if(kind==2u){
            float alpha=clamp(r+0.5-d,0.0,1.0);
            if(alpha<=0.0)discard;
            outputColor=vec4(vColor.rgb,vColor.a*alpha);
          }else{
            float alpha=clamp(1.0-abs(d-r),0.0,1.0);
            if(alpha<=0.0)discard;
            outputColor=vec4(vColor.rgb,vColor.a*alpha);
          }
          return;
        }
        vec4 t=texture(uImage,vTexCoord);
        float opaque=float(vMeta&1u);
        outputColor=vec4(t.rgb*vColor.rgb,mix(t.a,1.0,opaque)*vColor.a);
      }`
    );
    this.instExtraLoc = gl.getUniformLocation(this.instProgram, 'uExtra');

    // Free triangle program (3D perspective meshes, ModiGraphF, DrawTriangle).
    this.freeProgram = linkProgram(
      `#version 300 es
      layout(location=0) in vec2 aPos;
      layout(location=1) in vec2 aDepth;
      layout(location=2) in vec2 aUV;
      layout(location=3) in vec4 aColor;
      layout(location=4) in uint aMeta;
      layout(location=5) in vec2 aDelta;
      uniform float uExtra;
      out vec2 vTexCoord;
      out vec4 vColor;
      flat out uint vMeta;
      void main(){
        vec2 p=aPos+aDelta*uExtra;
        gl_Position=vec4((p.x/320.0-1.0)*aDepth.x,(1.0-p.y/240.0)*aDepth.x,(aDepth.y*2.0-1.0)*aDepth.x,aDepth.x);
        vTexCoord=aUV;
        vColor=aColor;
        vMeta=aMeta;
      }`,
      `#version 300 es
      precision mediump float;
      uniform sampler2D uImage;
      in vec2 vTexCoord;
      in vec4 vColor;
      flat in uint vMeta;
      out vec4 outputColor;
      void main(){
        vec4 t=texture(uImage,vTexCoord);
        float opaque=float(vMeta&1u);
        outputColor=vec4(t.rgb*vColor.rgb,mix(t.a,1.0,opaque)*vColor.a);
      }`
    );
    this.freeExtraLoc = gl.getUniformLocation(this.freeProgram, 'uExtra');

    // Unit quad VBO for instanced rendering.
    this.quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);

    const setupInstVao = (vao, instBuf) => {
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, INSTANCE_STRIDE, 0); gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, INSTANCE_STRIDE, 8); gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, INSTANCE_STRIDE, 16); gl.vertexAttribDivisor(3, 1);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, INSTANCE_STRIDE, 20); gl.vertexAttribDivisor(4, 1);
      gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, INSTANCE_STRIDE, 36); gl.vertexAttribDivisor(5, 1);
      gl.enableVertexAttribArray(6); gl.vertexAttribIPointer(6, 1, gl.UNSIGNED_INT, INSTANCE_STRIDE, 40); gl.vertexAttribDivisor(6, 1);
      gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 2, gl.FLOAT, false, INSTANCE_STRIDE, 44); gl.vertexAttribDivisor(7, 1);
    };

    this.instBuffer = gl.createBuffer();
    this.instVao = gl.createVertexArray();
    setupInstVao(this.instVao, this.instBuffer);

    this.textBuffer = gl.createBuffer();
    this.textVao = gl.createVertexArray();
    setupInstVao(this.textVao, this.textBuffer);

    this.freeBuffer = gl.createBuffer();
    this.freeVao = gl.createVertexArray();
    gl.bindVertexArray(this.freeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.freeBuffer);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, FREE_VERT_STRIDE, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, FREE_VERT_STRIDE, 8);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, FREE_VERT_STRIDE, 16);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, FREE_VERT_STRIDE, 24);
    gl.enableVertexAttribArray(4); gl.vertexAttribIPointer(4, 1, gl.UNSIGNED_INT, FREE_VERT_STRIDE, 28);
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 2, gl.FLOAT, false, FREE_VERT_STRIDE, 32);

    this.textures = new Set();
    this.texturesById = [null];
    this.white = this.texture({ width: 1, height: 1, data: new Uint8Array([255, 255, 255, 255]) }); // texId = 1
    this.program = this.instProgram;
    this.buffer = this.instBuffer;
    this.vao = this.instVao;

    gl.enable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.disable(gl.DEPTH_TEST);

    this.smoothing = true;
    this.wasmCore = null;
    this.renderHeaderPtr = 0;
    this.textRenderer = null;
    this.resolveFont = null;
    this.uploadedSerial = -1;
    this.textBatches = [];
    this.lastBatchCount = 0;
    this.lastInstanceCount = 0;
    this.commands = [];
    this.batches = [];
  }

  bindWasm(core, headerPtr, textRenderer, resolveFont) {
    this.wasmCore = core;
    this.renderHeaderPtr = headerPtr;
    this.textRenderer = textRenderer;
    this.resolveFont = resolveFont;
    textRenderer?.attachGL(this.gl);
  }

  setSmoothing(enabled) {
    this.smoothing = !!enabled;
  }

  texture(image) {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (image.data) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, image.width, image.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, image.data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const texId = this.texturesById.length;
    this.texturesById.push(texture);
    const graph = { texture, texId, width: image.videoWidth || image.width, height: image.videoHeight || image.height };
    this.textures.add(graph);
    return graph;
  }

  releaseTexture(graph) {
    const texture = graph?.texture;
    if (!texture) return;
    this.gl.deleteTexture(texture);
    if (graph.texId && this.texturesById[graph.texId] === texture) this.texturesById[graph.texId] = null;
    this.textures.delete(graph);
  }

  clear() {
    this.uploadedSerial = -1;
  }

  uploadWasmFrame() {
    const core = this.wasmCore;
    if (!core || !this.renderHeaderPtr) return false;
    const hBase = this.renderHeaderPtr >>> 2;
    const H32 = core.HEAPU32;
    const batchCount = H32[hBase + 0];
    const instCount = H32[hBase + 1];
    const freeCount = H32[hBase + 2];
    const textCount = H32[hBase + 3];
    const batchesPtr = H32[hBase + 5];
    const instPtr = H32[hBase + 6];
    const freePtr = H32[hBase + 7];
    const textCmdsPtr = H32[hBase + 8];
    const textArenaPtr = H32[hBase + 9];
    const serial = H32[hBase + 11];

    this.lastBatchCount = batchCount;
    this.lastInstanceCount = instCount;
    if (this.uploadedSerial === serial) return true;
    this.uploadedSerial = serial;

    const gl = this.gl;
    if (instCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, core.HEAPU8.subarray(instPtr, instPtr + instCount * INSTANCE_STRIDE), gl.STREAM_DRAW);
    }
    if (freeCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.freeBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, core.HEAPU8.subarray(freePtr, freePtr + freeCount * FREE_VERT_STRIDE), gl.STREAM_DRAW);
    }

    this.textBatches.length = 0;
    if (textCount > 0 && this.textRenderer) {
      const HI32 = core.HEAP32;
      const HF32 = core.HEAPF32;
      const tr = this.textRenderer;
      let totalGlyphs = 0;
      for (let i = 0; i < textCount; i++) {
        const t32 = (textCmdsPtr + i * TEXT_CMD_STRIDE) >>> 2;
        const x = HI32[t32 + 0];
        const y = HI32[t32 + 1];
        const rgba = H32[t32 + 2];
        const edgeRgba = H32[t32 + 3];
        const fontHandle = H32[t32 + 4];
        const textOff = H32[t32 + 5];
        const textLen = H32[t32 + 6];
        const flags = H32[t32 + 7];
        const dx = HF32[t32 + 10];
        const dy = HF32[t32 + 11];
        const defaultSize = HI32[t32 + 12];
        const bytes = core.HEAPU8.subarray(textArenaPtr + textOff, textArenaPtr + textOff + textLen);
        const decoder = (flags & 256)
          ? (this.utf8Decoder ||= new TextDecoder('utf-8'))
          : (this.gbkDecoder ||= new TextDecoder('gbk'));
        const str = decoder.decode(bytes);
        const resolved = this.resolveFont ? this.resolveFont(fontHandle, defaultSize) : { style: null, size: defaultSize || 16 };
        const start = totalGlyphs;
        const emitted = tr.emitTextInstances(str, resolved.style, resolved.size, x, y, rgba, edgeRgba, (flags & 1) !== 0, dx, dy, totalGlyphs);
        this.textBatches[i] = { first: start, count: emitted };
        totalGlyphs += emitted;
      }
      if (totalGlyphs > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.textBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(tr.glyphBuffer, 0, totalGlyphs * INSTANCE_STRIDE), gl.STREAM_DRAW);
      }
    }
    this.cachedBatchCount = batchCount;
    this.cachedBatchesPtr = batchesPtr;
    return true;
  }

  present(alpha = 0) {
    const gl = this.gl;
    this.uploadWasmFrame();
    const core = this.wasmCore;
    if (!core || !this.renderHeaderPtr) {
      this.onPresent?.(performance.now());
      return;
    }

    const hBase = this.renderHeaderPtr >>> 2;
    const H32 = core.HEAPU32;
    const batchCount = H32[hBase + 0];
    const batchesPtr = H32[hBase + 5];
    const extra = this.smoothing !== false && Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 0;

    gl.viewport(0, 0, 640, 480);
    gl.scissor(0, 0, 640, 480);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (batchCount > 0) {
      let curProg = 0; // 1 = inst, 2 = free
      let curVao = null;
      let curTex = null;
      let curEq = -1;
      let curSrc = -1;
      let curDst = -1;
      let curAreaXY = -1;
      let curAreaWH = -1;
      const atlasTex = this.textRenderer?.atlasTexture || null;

      for (let i = 0; i < batchCount; i++) {
        const b32 = (batchesPtr + i * BATCH_STRIDE) >>> 2;
        const kind = H32[b32 + 0];
        const texId = H32[b32 + 1];
        const mode = H32[b32 + 2];
        const areaXY = H32[b32 + 3];
        const areaWH = H32[b32 + 4];
        const first = H32[b32 + 5];
        const count = H32[b32 + 6];
        if (count === 0) continue;

        const nextEq = mode === 3 ? gl.FUNC_REVERSE_SUBTRACT : gl.FUNC_ADD;
        if (curEq !== nextEq) { curEq = nextEq; gl.blendEquation(nextEq); }
        const nextSrc = mode === 4 ? gl.ZERO : gl.SRC_ALPHA;
        const nextDst = mode === 4 ? gl.SRC_COLOR : (mode === 2 || mode === 3) ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA;
        if (curSrc !== nextSrc || curDst !== nextDst) { curSrc = nextSrc; curDst = nextDst; gl.blendFunc(nextSrc, nextDst); }

        if (curAreaXY !== areaXY || curAreaWH !== areaWH) {
          curAreaXY = areaXY; curAreaWH = areaWH;
          gl.scissor(areaXY & 0xffff, areaXY >>> 16, areaWH & 0xffff, areaWH >>> 16);
        }

        if (kind === 0) {
          if (curProg !== 1) {
            curProg = 1;
            gl.useProgram(this.instProgram);
            gl.uniform1f(this.instExtraLoc, extra);
          }
          if (curVao !== this.instVao) { curVao = this.instVao; gl.bindVertexArray(this.instVao); }
          const tex = this.texturesById[texId] || this.white.texture;
          if (curTex !== tex) { curTex = tex; gl.bindTexture(gl.TEXTURE_2D, tex); }
          this.drawInstancedRange(this.instBuffer, 0, first, count);
        } else if (kind === 1) {
          if (curProg !== 2) {
            curProg = 2;
            gl.useProgram(this.freeProgram);
            gl.uniform1f(this.freeExtraLoc, extra);
          }
          if (curVao !== this.freeVao) { curVao = this.freeVao; gl.bindVertexArray(this.freeVao); }
          const tex = this.texturesById[texId] || this.white.texture;
          if (curTex !== tex) { curTex = tex; gl.bindTexture(gl.TEXTURE_2D, tex); }
          gl.drawArrays(gl.TRIANGLES, first, count);
        } else if (kind === 2) {
          const tb = this.textBatches[first];
          if (!tb || tb.count === 0 || !atlasTex) continue;
          if (curProg !== 1) {
            curProg = 1;
            gl.useProgram(this.instProgram);
            gl.uniform1f(this.instExtraLoc, extra);
          }
          if (curVao !== this.textVao) { curVao = this.textVao; gl.bindVertexArray(this.textVao); }
          if (curTex !== atlasTex) { curTex = atlasTex; gl.bindTexture(gl.TEXTURE_2D, atlasTex); }
          this.drawInstancedRange(this.textBuffer, 1, tb.first, tb.count);
        }
      }
    }

    this.onPresent?.(performance.now());
  }

  drawInstancedRange(buf, vaoKey, first, count) {
    const gl = this.gl;
    const off = first * INSTANCE_STRIDE;
    this.lastVaoOffsets ??= [0, 0];
    if (this.lastVaoOffsets[vaoKey] !== off) {
      this.lastVaoOffsets[vaoKey] = off;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, INSTANCE_STRIDE, off + 0);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, INSTANCE_STRIDE, off + 8);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, INSTANCE_STRIDE, off + 16);
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, INSTANCE_STRIDE, off + 20);
      gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, INSTANCE_STRIDE, off + 36);
      gl.vertexAttribIPointer(6, 1, gl.UNSIGNED_INT, INSTANCE_STRIDE, off + 40);
      gl.vertexAttribPointer(7, 2, gl.FLOAT, false, INSTANCE_STRIDE, off + 44);
    }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  destroy() {
    const gl = this.gl;
    for (const item of this.textures) gl.deleteTexture(item.texture);
    this.textures.clear();
    this.texturesById = [null];
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteBuffer(this.instBuffer);
    gl.deleteBuffer(this.textBuffer);
    gl.deleteBuffer(this.freeBuffer);
    gl.deleteVertexArray(this.instVao);
    gl.deleteVertexArray(this.textVao);
    gl.deleteVertexArray(this.freeVao);
    gl.deleteProgram(this.instProgram);
    gl.deleteProgram(this.freeProgram);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
