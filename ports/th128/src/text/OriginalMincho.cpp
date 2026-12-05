#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <map>
#include <vector>
#include <ft2build.h>
#include FT_FREETYPE_H
#include FT_GLYPH_H
#include FT_MODULE_H
#include FT_OUTLINE_H

namespace {
constexpr int width = 80, height = 44, scale = 4, leftPad = 8;
FT_Library library;
FT_Face face;
std::array<std::uint8_t, width * height> result;
using Sample = std::array<std::uint8_t, height * scale * width * scale>;
using Coverage = std::array<std::uint8_t, height * width>;
Sample rawSamples;

Coverage monochrome(FT_BitmapGlyph glyph, int baseline, bool ruby) {
    Sample samples{};
    const auto& bitmap = glyph->bitmap;
    for (unsigned row = 0; row < bitmap.rows; ++row) {
        const int y = baseline*scale - glyph->top + row;
        if (y < 0 || y >= height*scale) continue;
        for (unsigned column = 0; column < bitmap.width; ++column) {
            if (!(bitmap.buffer[row*bitmap.pitch+column/8] & (0x80 >> (column % 8)))) continue;
            const int x = glyph->left + leftPad*scale + column;
            if (x >= 0 && x < width*scale) samples[y*width*scale+x] = 1;
            if (ruby && x+scale >= 0 && x+scale < width*scale) samples[y*width*scale+x+scale] = 1;
        }
    }
    rawSamples=samples;
    Coverage out{};
    for (int y = 0; y < height*scale; ++y)
        for (int x = 0; x < width*scale; ++x)
            out[y/scale*width+x/scale] += samples[y*width*scale+x];
    return out;
}
}

extern "C" {
const std::uint8_t* read_raw_samples() { return rawSamples.data(); }
int open_reference_font(const std::uint8_t* bytes, int length) {
    if (face || !bytes || length <= 0 || length > 32*1024*1024) return 0;
    if (!library && FT_Init_FreeType(&library)) return 0;
    FT_UInt version = 35;
    if (FT_Property_Set(library,"truetype","interpreter-version",&version)) return 0;
    if (FT_New_Memory_Face(library,bytes,length,0,&face)) return 0;
    return 1;
}

static const std::uint8_t* rasterMonochrome(std::uint32_t character, int size, int ruby, int precision) {
    if (!face || (size != 15 && size != 32 && size != 40)) return nullptr;
    if (FT_Set_Pixel_Sizes(face, 0, size)) return nullptr;
    const FT_UInt glyphIndex = FT_Get_Char_Index(face, character);
    if (!glyphIndex || FT_Load_Glyph(face, glyphIndex, FT_LOAD_TARGET_MONO | FT_LOAD_NO_BITMAP)) return nullptr;
    if (precision) face->glyph->outline.flags |= FT_OUTLINE_HIGH_PRECISION;
    const int baseline = ruby ? 15 : size == 32 ? 30 : 36;
    FT_Glyph glyph;
    if (FT_Get_Glyph(face->glyph, &glyph)) return nullptr;
    const FT_Matrix transform{scale * 65536,0,0,scale * 65536};
    const auto error = FT_Glyph_Transform(glyph,&transform,nullptr) ||
        FT_Glyph_To_Bitmap(&glyph,FT_RENDER_MODE_MONO,nullptr,1);
    if (error) {
        FT_Done_Glyph(glyph);
        return nullptr;
    }
    const auto canonical = monochrome(reinterpret_cast<FT_BitmapGlyph>(glyph),baseline,ruby != 0);
    FT_Done_Glyph(glyph);
    for (std::size_t i = 0; i < result.size(); ++i) result[i] = canonical[i] >= 2;
    return result.data();
}
}


extern "C" void set_reference_skip_writes(int);

namespace {
struct Edge {
    FT_Vector start, control, end;
    bool quadratic;
};

struct ContourReader {
    FT_Vector previous{};
    std::vector<Edge> edges;

    static int move(const FT_Vector* point, void* data) {
        static_cast<ContourReader*>(data)->previous = *point;
        return 0;
    }

    static int line(const FT_Vector* to, void* data) {
        auto& reader = *static_cast<ContourReader*>(data);
        const auto from = reader.previous;
        if (from.x != to->x || from.y != to->y) reader.edges.push_back({from, {}, *to, false});
        reader.previous = *to;
        return 0;
    }

    static int conic(const FT_Vector* control, const FT_Vector* to, void* data) {
        auto& reader = *static_cast<ContourReader*>(data);
        reader.edges.push_back({reader.previous, *control, *to, true});
        reader.previous = *to;
        return 0;
    }

    static int cubic(const FT_Vector*, const FT_Vector*, const FT_Vector*, void*) {
        return 1;
    }
};

struct Crossing {
    const Edge* edge;
    double x, t, dx, dy;
    int winding;
};

constexpr double edgeTolerance = 1e-9;
constexpr int coordinateStep = 64 / scale;

bool turns(double a, double b, double c) {
    return (b-a)*(c-b) < 0;
}

void addCrossings(const Edge& edge, double y, std::vector<Crossing>& crossings) {
    const auto [p,q,r,quadratic] = edge;
    const double minimum = quadratic ? std::min({p.y,q.y,r.y}) : std::min(p.y,r.y);
    const double maximum = quadratic ? std::max({p.y,q.y,r.y}) : std::max(p.y,r.y);
    if (y < minimum || y > maximum || minimum == maximum) return;
    const double kx = quadratic ? p.x-2.*q.x+r.x : 0;
    const double ky = quadratic ? p.y-2.*q.y+r.y : 0;
    const double bx = quadratic ? 2.*(q.x-p.x) : r.x-p.x;
    const double by = quadratic ? 2.*(q.y-p.y) : r.y-p.y;
    const double cy = p.y-y;
    const double startX = p.x;
    auto add = [&](double t) {
        const double dy = by+2*t*ky;
        if (t < 0 || t > 1 || (t == 0 && dy < 0) || (t == 1 && dy > 0)) return;
        const double x = (kx*t+bx)*t+startX;
        crossings.push_back({&edge,x,t,bx+2*t*kx,dy,dy>0 ? 1 : -1});
    };
    if (ky == 0) {
        if (by != 0) add(-cy/by);
        return;
    }
    const double discriminant = by*by-4*ky*cy;
    if (discriminant <= 0) return;
    const double root = std::sqrt(discriminant);
    add((-by-root)/(2*ky));
    add((-by+root)/(2*ky));
}

void adjustBoundary(const Crossing& tie, double y, int row, const std::vector<Edge>& edges,
                    const std::vector<Crossing>& crossings) {
    if (!tie.edge->quadratic || tie.t <= 0 || tie.t >= 1 || std::abs(tie.dy) < edgeTolerance) return;
    const int column = std::lround((tie.x-coordinateStep/2)/coordinateStep)+leftPad*scale;
    if (column < 0 || column >= width*scale) return;
    const double sample = (column-leftPad*scale)*coordinateStep+coordinateStep/2;
    if (std::abs(tie.x-sample) >= edgeTolerance) return;

    const auto [p,q,r,_quadratic] = *tie.edge;
    const bool xTurn = turns(p.x,q.x,r.x);
    if (turns(p.y,q.y,r.y)) return;
    bool useLineRule = false;
    if (xTurn) {
        const double extremumT = double(p.x-q.x)/(p.x-2.*q.x+r.x);
        const double u = 1-extremumT;
        const double extremumY = u*u*p.y+2*u*extremumT*q.y+extremumT*extremumT*r.y;
        const double distance = std::abs(y-extremumY);
        useLineRule = distance > 0 && distance < coordinateStep;
        if (tie.dy < 0 && tie.t > extremumT) {
            useLineRule = false;
        } else if (!useLineRule && !(tie.t < extremumT && tie.dx < 0 && tie.dy > 0)) {
            return;
        }
    }

    int leftWinding = 0, rightWinding = 0, coincident = 0;
    for (const auto& other : crossings) {
        if (other.x > sample-edgeTolerance) leftWinding += other.winding;
        if (other.x > sample+edgeTolerance) rightWinding += other.winding;
        if (std::abs(other.x-sample) < edgeTolerance) coincident++;
    }
    if (coincident != 1 || bool(leftWinding) == bool(rightWinding)) return;
    for (const auto& edge : edges) {
        if (!edge.quadratic && edge.start.y == y && edge.end.y == y &&
            std::min(edge.start.x,edge.end.x) <= sample && sample <= std::max(edge.start.x,edge.end.x)) return;
    }

    const double normal = p.x-2.*q.x+r.x-(tie.dx/tie.dy)*(p.y-2.*q.y+r.y);
    if (std::abs(normal) < edgeTolerance) return;
    const double xExtremum = xTurn ? double(p.x-q.x)/(p.x-2.*q.x+r.x) : 0;
    const bool afterDescendingTurn = xTurn && tie.dy < 0 && tie.t > xExtremum;
    const bool useLeft = !afterDescendingTurn && (useLineRule ? tie.dy < 0 : normal > 0);
    rawSamples[row*width*scale+column] = useLeft ? leftWinding != 0 : rightWinding != 0;
}


constexpr int sampleWidth = width * scale;
constexpr int sampleHeight = height * scale;
using Integer = std::int64_t;

// The native 4x grid uses 6-bit fractional coordinates. Walk the integer
// curve only near coverage boundaries, where an exact intersection can put
// the outline on a different side of a sample than the native scaler.

// Signed floor division is needed at the surrounding pixel centers.
Integer floorDivide(Integer value, Integer divisor) {
    return value >= 0 ? value / divisor : -((-value + divisor - 1) / divisor);
}
Integer nearestDivide(Integer value, Integer divisor) {
    const Integer magnitude = (std::abs(value) + std::abs(divisor) / 2)/std::abs(divisor);
    return (value<0)!=(divisor<0) ? -magnitude : magnitude;
}
int magnitudeBits(Integer value) {
    int count=0;
    for(value=std::abs(value);value;value>>=1)++count;
    return count;
}

struct ScanPoint { Integer x, y; };
using CurveRows = std::map<int, std::vector<int>>;

void scanCurvePiece(ScanPoint p, ScanPoint q, ScanPoint r, CurveRows& rows) {
    const int sx = r.x>p.x ? 1 : -1;
    const int sy = r.y>p.y ? 1 : -1;
    auto first = [](Integer start, int sign) {return floorDivide(start+(sign>0?32:-33),64);};
    auto after = [](Integer end, int sign) {return floorDivide(end+(sign>0?31:32),64)-(sign<0);};
    Integer x=first(p.x,sx),y=first(p.y,sy);
    const Integer endX=after(r.x,sx),endY=after(r.y,sy);
    if ((endX-x)*sx<0 || (endY-y)*sy<0) return;
    const Integer u0=(q.x-p.x)*sx,v0=(q.y-p.y)*sy;
    const Integer w0=(r.x-p.x)*sx,h0=(r.y-p.y)*sy;
    const int spanBits=magnitudeBits(std::max(w0,h0));
    const int rank=magnitudeBits(2*(u0*h0-v0*w0))+spanBits;
    // Fit the decision variable to the native scaler's fixed-point range.
    const int shift = rank<30 ? 0 : (rank-30)/3+1;
    const Integer step=64>>shift;
    const auto fixed = [&](Integer value) {
        return shift?floorDivide(value+(Integer(1)<<(shift-1)),Integer(1)<<shift):value;
    };
    const Integer u=fixed(u0),v=fixed(v0),w=fixed(w0),h=fixed(h0);
    const Integer dx=fixed((64*x+32-p.x)*sx),dy=fixed((64*y+32-p.y)*sy);
    const Integer det=2*(u*h-v*w),kx=w-2*u,ky=h-2*v;
    const Integer xx=ky*ky,yy=kx*kx,xy=-kx*ky;
    const Integer bx=det*v,by=-det*u;
    const bool small=spanBits<=7;
    const Integer factor=small?2*step:1;
    Integer f=small?(xx*dx+2*(xy*dy+bx))*dx+(yy*dy+2*by)*dy:
        floorDivide((xx/2)*dx+xy*dy+bx,step)*dx+floorDivide((yy/2)*dy+by,step)*dy;
    f+=sx<0 && sy>0;
    Integer fx=factor*(xx*(dx+step/2)+xy*dy+bx);
    Integer fy=factor*(yy*(dy+step/2)+xy*dx+by);
    const Integer fxx=xx*step*factor,fyy=yy*step*factor,fxy=xy*step*factor;
    while(y!=endY){
        const bool takeX=x!=endX && (det>0 ? f<0 || fy>fyy/2 : f>=0 && fx<=fxx/2);
        if(takeX){x+=sx;f+=fx;fx+=fxx;fy+=fxy;}
        else{rows[static_cast<int>(y)].push_back(static_cast<int>(x+(sx<0)));y+=sy;f+=fy;fy+=fyy;fx+=fxy;}
    }
}

void scanCurve(ScanPoint p, ScanPoint q, ScanPoint r, CurveRows& rows, int depth=0) {
    if(depth>16)return;
    // Split at an extremum before stepping monotonically across the grid.
    for (const bool yAxis : {true,false}) {
        const auto coordinate=[&](ScanPoint a){return yAxis?a.y:a.x;};
        const Integer left=coordinate(q)-coordinate(p);
        const Integer right=coordinate(r)-coordinate(q);
        if(left*right>=0)continue;
        const auto subdivide=[&](ScanPoint a,ScanPoint b) {
            return ScanPoint{a.x+nearestDivide((b.x-a.x)*left,left-right),
                             a.y+nearestDivide((b.y-a.y)*left,left-right)};
        };
        const auto a=subdivide(p,q),b=subdivide(q,r);
        auto center=subdivide(a,b);
        if(yAxis)center.y=a.y;else center.x=a.x;
        scanCurve(p,a,center,rows,depth+1);
        scanCurve(center,b,r,rows,depth+1);
        return;
    }
    if(std::max(std::abs(r.x-p.x),std::abs(r.y-p.y))>3200){
        const auto half=[](ScanPoint a,ScanPoint b){
            return ScanPoint{floorDivide(a.x+b.x,2),floorDivide(a.y+b.y,2)};
        };
        const auto a=half(p,q),b=half(q,r),center=half(a,b);
        scanCurve(p,a,center,rows,depth+1);
        scanCurve(center,b,r,rows,depth+1);
        return;
    }
    if((q.x-p.x)*(r.y-p.y)!=(q.y-p.y)*(r.x-p.x))scanCurvePiece(p,q,r,rows);
}

void applyIntegerCurveNearEdges(const std::vector<Crossing>& crossings, int row, int scanY,
                                std::map<const Edge*,CurveRows>& cache) {
    constexpr double radius = 2.01;
    for(const auto& tie:crossings){
        if (!tie.edge->quadratic)continue;
        const int col=std::lround((tie.x-coordinateStep/2)/coordinateStep);
        if(col+leftPad*scale<0||col+leftPad*scale>=width*scale)continue;
        const double sample=col*coordinateStep+coordinateStep/2;
        const double distance=std::abs(tie.x-sample);
        if (distance>radius)continue;
        if (std::count_if(crossings.begin(),crossings.end(),[&](const auto& other) {
            return std::abs(other.x-sample)<=radius;
        })!=1) continue;
        auto inserted=cache.try_emplace(tie.edge);
        auto& rows=inserted.first->second;
        if (inserted.second) {
            const auto scaled=[](FT_Vector p){return ScanPoint{4*p.x,4*p.y};};
            scanCurve(scaled(tie.edge->start),scaled(tie.edge->control),scaled(tie.edge->end),rows);
            for(auto& entry:rows)std::sort(entry.second.begin(),entry.second.end());
        }
        const auto found=rows.find(scanY);
        if(found==rows.end())continue;
        // A quadratic can cross a row twice; pair crossings in x order.
        std::vector<const Crossing*> same;
        for(const auto& crossing:crossings)if(crossing.edge==tie.edge)same.push_back(&crossing);
        if(same.size()!=found->second.size())continue;
        std::sort(same.begin(),same.end(),[](auto* a,auto* b){return a->x<b->x;});
        const auto event=std::find(same.begin(),same.end(),&tie)-same.begin();
        const bool left=col<found->second[event];
        if(distance<edgeTolerance){
            // A tangent that snaps both crossings to one boundary has no fill.
            if(same.size()!=2 || found->second[0]!=found->second[1])continue;
        }else if(left==(tie.x>sample))continue;
        int winding=0;
        for(const auto& other:crossings){
            const auto aligned=std::find(same.begin(),same.end(),&other);
            if(aligned!=same.end()?col<found->second[aligned-same.begin()]:other.x>sample+edgeTolerance)winding+=other.winding;
        }
        rawSamples[row*sampleWidth+col+leftPad*scale]=winding!=0;
    }
}
void adjustBodySamples(FT_Outline& outline, int pixelSize) {
    ContourReader reader;
    const FT_Outline_Funcs funcs{ContourReader::move,ContourReader::line,ContourReader::conic,ContourReader::cubic,0,0};
    if (FT_Outline_Decompose(&outline,&funcs,&reader)) return;
    const int baseline = pixelSize == 32 ? 30 : 36;
    std::map<const Edge*,CurveRows> integerScans;
    std::vector<Crossing> crossings;
    crossings.reserve(reader.edges.size());
    for (int row=0; row<height*scale; row++) {
        const int y = baseline*64-row*coordinateStep-coordinateStep/2;
        crossings.clear();
        for (const auto& edge : reader.edges) addCrossings(edge,y,crossings);
        for (const auto& tie : crossings) adjustBoundary(tie,y,row,reader.edges,crossings);
        applyIntegerCurveNearEdges(crossings,row,baseline*scale-1-row,integerScans);
    }

    result.fill(0);
    for (int y=0; y<height*scale; y++) {
        for (int x=0; x<width*scale; x++) {
            result[y/scale*width+x/scale] += rawSamples[y*width*scale+x];
        }
    }
    for (auto& pixel : result) pixel = pixel >= 2;
}
}

extern "C" const std::uint8_t* raster_reference_glyph(std::uint32_t character,int size,int ruby,int precision) {
    const bool adjust = !ruby;
    set_reference_skip_writes(adjust ? 1 : 0);
    const auto* output = rasterMonochrome(character,size,ruby,precision);
    if (output && adjust) adjustBodySamples(face->glyph->outline,size);
    return output;
}
