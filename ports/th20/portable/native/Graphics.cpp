#include "Host.hpp"
#include <eagler/presentation/SdlGameViewport.hpp>
#include <eagler/presentation/SdlGlesClipControl.hpp>
#include <algorithm>

using namespace eagler::presentation;

u32 w2c_env_touhou_clip_control(w2c_env*) { return UseZeroToOneClipDepth(); }
u32 w2c_env_touhou_output_units(w2c_env* h) {
    const auto view = SdlGameViewport(h->window);
    return std::clamp(std::min(view.width / 4, view.height / 3), 80, 640);
}
void w2c_env_th20_display_target(w2c_env* h, u32 width, u32 height) {
    const auto view = SdlGameViewport(h->window);
    const int top = view.drawableHeight - view.y;
    glColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    glBlitFramebuffer(0, 0, width, height, view.x, top, view.x + view.width, top - view.height,
                      GL_COLOR_BUFFER_BIT, NearestScalingEnabled() ? GL_NEAREST : GL_LINEAR);
}

// Values pass directly through the GLES ABI. Object lists, source strings
// and CPU data below are views into the checked 32-bit game memory.
void w2c_env_glActiveTexture(w2c_env*, u32 a) { glActiveTexture(a); }
void w2c_env_glAttachShader(w2c_env*, u32 a, u32 b) { glAttachShader(a, b); }
void w2c_env_glBindBuffer(w2c_env*, u32 a, u32 b) { glBindBuffer(a, b); }
void w2c_env_glBindFramebuffer(w2c_env*, u32 a, u32 b) { glBindFramebuffer(a, b); }
void w2c_env_glBindRenderbuffer(w2c_env*, u32 a, u32 b) { glBindRenderbuffer(a, b); }
void w2c_env_glBindTexture(w2c_env*, u32 a, u32 b) { glBindTexture(a, b); }
void w2c_env_glBindVertexArray(w2c_env*, u32 a) { glBindVertexArray(a); }
void w2c_env_glBlendEquation(w2c_env*, u32 a) { glBlendEquation(a); }
void w2c_env_glBlendEquationSeparate(w2c_env*, u32 a, u32 b) { glBlendEquationSeparate(a, b); }
void w2c_env_glBlendFunc(w2c_env*, u32 a, u32 b) { glBlendFunc(a, b); }
void w2c_env_glBlendFuncSeparate(w2c_env*, u32 a, u32 b, u32 c, u32 d) { glBlendFuncSeparate(a, b, c, d); }
void w2c_env_glBlitFramebuffer(w2c_env*, u32 a, u32 b, u32 c, u32 d, u32 e, u32 f, u32 g, u32 h, u32 i, u32 j) { glBlitFramebuffer(a, b, c, d, e, f, g, h, i, j); }
void w2c_env_glClear(w2c_env*, u32 a) { glClear(a); }
void w2c_env_glClearColor(w2c_env*, f32 a, f32 b, f32 c, f32 d) { glClearColor(a, b, c, d); }
void w2c_env_glClearDepthf(w2c_env*, f32 a) { glClearDepthf(a); }
void w2c_env_glClearStencil(w2c_env*, u32 a) { glClearStencil(a); }
void w2c_env_glColorMask(w2c_env*, u32 a, u32 b, u32 c, u32 d) { glColorMask(a, b, c, d); }
void w2c_env_glCompileShader(w2c_env*, u32 a) { glCompileShader(a); }
u32 w2c_env_glCreateProgram(w2c_env*) { return glCreateProgram(); }
u32 w2c_env_glCreateShader(w2c_env*, u32 a) { return glCreateShader(a); }
void w2c_env_glCullFace(w2c_env*, u32 a) { glCullFace(a); }
void w2c_env_glDeleteBuffers(w2c_env* h, u32 count, u32 ids) {
    if (count) glDeleteBuffers(count, h->at<GLuint>(ids, count));
}
void w2c_env_glDeleteFramebuffers(w2c_env* h, u32 count, u32 ids) {
    if (count) glDeleteFramebuffers(count, h->at<GLuint>(ids, count));
}
void w2c_env_glDeleteProgram(w2c_env*, u32 a) { glDeleteProgram(a); }
void w2c_env_glDeleteRenderbuffers(w2c_env* h, u32 count, u32 ids) {
    if (count) glDeleteRenderbuffers(count, h->at<GLuint>(ids, count));
}
void w2c_env_glDeleteShader(w2c_env*, u32 a) { glDeleteShader(a); }
void w2c_env_glDeleteTextures(w2c_env* h, u32 count, u32 ids) {
    if (count) glDeleteTextures(count, h->at<GLuint>(ids, count));
}
void w2c_env_glDeleteVertexArrays(w2c_env* h, u32 count, u32 ids) {
    if (count) glDeleteVertexArrays(count, h->at<GLuint>(ids, count));
}
void w2c_env_glDepthFunc(w2c_env*, u32 a) { glDepthFunc(a); }
void w2c_env_glDepthMask(w2c_env*, u32 a) { glDepthMask(a); }
void w2c_env_glDepthRangef(w2c_env*, f32 a, f32 b) { glDepthRangef(a, b); }
void w2c_env_glDisable(w2c_env*, u32 a) { glDisable(a); }
void w2c_env_glDisableVertexAttribArray(w2c_env*, u32 a) { glDisableVertexAttribArray(a); }
void w2c_env_glDrawArrays(w2c_env*, u32 a, u32 b, u32 c) { glDrawArrays(a, b, c); }
void w2c_env_glDrawArraysInstanced(w2c_env*, u32 a, u32 b, u32 c, u32 d) { glDrawArraysInstanced(a, b, c, d); }
void w2c_env_glEnable(w2c_env*, u32 a) { glEnable(a); }
void w2c_env_glEnableVertexAttribArray(w2c_env*, u32 a) { glEnableVertexAttribArray(a); }
void w2c_env_glFramebufferRenderbuffer(w2c_env*, u32 a, u32 b, u32 c, u32 d) { glFramebufferRenderbuffer(a, b, c, d); }
void w2c_env_glFramebufferTexture2D(w2c_env*, u32 a, u32 b, u32 c, u32 d, u32 e) { glFramebufferTexture2D(a, b, c, d, e); }
void w2c_env_glFrontFace(w2c_env*, u32 a) { glFrontFace(a); }
void w2c_env_glGenBuffers(w2c_env* h, u32 count, u32 ids) {
    if (count) glGenBuffers(count, h->at<GLuint>(ids, count));
}
void w2c_env_glGenFramebuffers(w2c_env* h, u32 count, u32 ids) {
    if (count) glGenFramebuffers(count, h->at<GLuint>(ids, count));
}
void w2c_env_glGenRenderbuffers(w2c_env* h, u32 count, u32 ids) {
    if (count) glGenRenderbuffers(count, h->at<GLuint>(ids, count));
}
void w2c_env_glGenTextures(w2c_env* h, u32 count, u32 ids) {
    if (count) glGenTextures(count, h->at<GLuint>(ids, count));
}
void w2c_env_glGenVertexArrays(w2c_env* h, u32 count, u32 ids) {
    if (count) glGenVertexArrays(count, h->at<GLuint>(ids, count));
}
void w2c_env_glLinkProgram(w2c_env*, u32 a) { glLinkProgram(a); }
void w2c_env_glPixelStorei(w2c_env*, u32 a, u32 b) { glPixelStorei(a, b); }
void w2c_env_glRenderbufferStorage(w2c_env*, u32 a, u32 b, u32 c, u32 d) { glRenderbufferStorage(a, b, c, d); }
void w2c_env_glScissor(w2c_env*, u32 a, u32 b, u32 c, u32 d) { glScissor(a, b, c, d); }
void w2c_env_glStencilMask(w2c_env*, u32 a) { glStencilMask(a); }
void w2c_env_glTexParameteri(w2c_env*, u32 a, u32 b, u32 c) { glTexParameteri(a, b, c); }
void w2c_env_glUniform1f(w2c_env*, u32 a, f32 b) { glUniform1f(a, b); }
void w2c_env_glUniform1i(w2c_env*, u32 a, u32 b) { glUniform1i(a, b); }
void w2c_env_glUseProgram(w2c_env*, u32 a) { glUseProgram(a); }
void w2c_env_glVertexAttrib2f(w2c_env*, u32 a, f32 b, f32 c) { glVertexAttrib2f(a, b, c); }
void w2c_env_glVertexAttrib4f(w2c_env*, u32 a, f32 b, f32 c, f32 d, f32 e) { glVertexAttrib4f(a, b, c, d, e); }
void w2c_env_glVertexAttribDivisor(w2c_env*, u32 a, u32 b) { glVertexAttribDivisor(a, b); }
void w2c_env_glViewport(w2c_env*, u32 a, u32 b, u32 c, u32 d) { glViewport(a, b, c, d); }

void w2c_env_glShaderSource(w2c_env* h, u32 shader, u32 count, u32 strings, u32 lengths) {
    // Renderer::shader supplies exactly one null-terminated string.
    if (count != 1 || lengths) throw std::runtime_error("Invalid TH20 shader source");
    const auto* source = h->text(*h->at<u32>(strings));
    glShaderSource(shader, 1, &source, nullptr);
}
u32 w2c_env_glGetUniformLocation(w2c_env* h, u32 program, u32 name) {
    return glGetUniformLocation(program, h->text(name));
}
void w2c_env_glGetProgramiv(w2c_env* h, u32 program, u32 param, u32 out) {
    glGetProgramiv(program, param, h->at<GLint>(out));
}
void w2c_env_glGetShaderiv(w2c_env* h, u32 shader, u32 param, u32 out) {
    glGetShaderiv(shader, param, h->at<GLint>(out));
}
void w2c_env_glGetShaderInfoLog(w2c_env* h, u32 shader, u32 size, u32 length, u32 log) {
    glGetShaderInfoLog(shader, size, length ? h->at<GLsizei>(length) : nullptr, h->at<char>(log, size));
}
void w2c_env_glGetProgramInfoLog(w2c_env* h, u32 program, u32 size, u32 length, u32 log) {
    glGetProgramInfoLog(program, size, length ? h->at<GLsizei>(length) : nullptr, h->at<char>(log, size));
}
void w2c_env_glUniform3fv(w2c_env* h, u32 location, u32 count, u32 data) {
    glUniform3fv(location, count, h->at<float>(data, u64(count) * 3));
}
void w2c_env_glUniform4fv(w2c_env* h, u32 location, u32 count, u32 data) {
    glUniform4fv(location, count, h->at<float>(data, u64(count) * 4));
}
void w2c_env_glUniformMatrix4fv(w2c_env* h, u32 location, u32 count, u32 transpose, u32 data) {
    glUniformMatrix4fv(location, count, transpose, h->at<float>(data, u64(count) * 16));
}
void w2c_env_glBufferData(w2c_env* h, u32 target, u32 size, u32 data, u32 usage) {
    glBufferData(target, size, data ? h->at(data, size) : nullptr, usage);
}
// These two offsets are relative to bound GL buffers, not linear memory.
void w2c_env_glDrawElements(w2c_env*, u32 mode, u32 count, u32 type, u32 offset) {
    glDrawElements(mode, count, type, reinterpret_cast<const void*>(uintptr_t(offset)));
}
void w2c_env_glVertexAttribPointer(w2c_env*, u32 index, u32 size, u32 type, u32 normalized, u32 stride, u32 offset) {
    glVertexAttribPointer(index, size, type, normalized, stride, reinterpret_cast<const void*>(uintptr_t(offset)));
}

namespace {
u8* pixels(w2c_env* host, u32 offset, u32 width, u32 height, u32 format, u32 type) {
    unsigned bytes;
    if (format == GL_RGBA && type == GL_UNSIGNED_BYTE) bytes = 4;
    else if (format == GL_RGB && type == GL_UNSIGNED_BYTE) bytes = 3;
    else if (format == GL_RGBA && type == GL_UNSIGNED_SHORT_4_4_4_4) bytes = 2;
    else if (format == GL_RG && type == GL_FLOAT) bytes = 8;
    else throw std::runtime_error("Unsupported TH20 texture format");
    const auto area = u64(width) * height;
    if (area > UINT32_MAX / bytes) throw std::runtime_error("Invalid TH20 surface size");
    return host->at(offset, area * bytes);
}
}
void w2c_env_glTexImage2D(w2c_env* h, u32 target, u32 level, u32 internal, u32 w, u32 height,
                          u32 border, u32 format, u32 type, u32 data) {
    glTexImage2D(target, level, internal, w, height, border, format, type,
                 data ? pixels(h, data, w, height, format, type) : nullptr);
}
void w2c_env_glTexSubImage2D(w2c_env* h, u32 target, u32 level, u32 x, u32 y, u32 w, u32 height,
                             u32 format, u32 type, u32 data) {
    glTexSubImage2D(target, level, x, y, w, height, format, type, pixels(h, data, w, height, format, type));
}
void w2c_env_glReadPixels(w2c_env* h, u32 x, u32 y, u32 w, u32 height, u32 format, u32 type, u32 data) {
    glReadPixels(x, y, w, height, format, type, pixels(h, data, w, height, format, type));
}
