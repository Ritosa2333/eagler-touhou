#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <map>

namespace eagler::presentation {

struct Argb4444Image {
    const std::uint8_t* pixels;
    std::uint32_t width, height, pitch, version;
};

class Argb4444QuadCrop {
public:
    struct Vertex {
        float x, y, z, reciprocalW;
        std::uint32_t color;
        float u, v;
    };
    using Quad = std::array<Vertex, 4>;

    struct Mesh {
        std::array<Vertex, 10> vertices;
        std::array<std::uint16_t, 18> indices;
        unsigned vertexCount = 0, indexCount = 0;
    };

    bool Crop(const Argb4444Image& image, std::uint32_t originX, std::uint32_t originY,
              const std::uint8_t* vertices, Quad& output, Mesh& mesh)
    {
        mesh.vertexCount = mesh.indexCount = 0;
        Quad original;
        std::memcpy(original.data(), vertices, sizeof original);
        const auto& first = original[0];
        if (!(first.reciprocalW > 0 && std::isfinite(first.reciprocalW) && std::isfinite(first.z))) return false;

        for (const auto& vertex : original) {
            if (vertex.reciprocalW != first.reciprocalW || vertex.z != first.z || vertex.color != first.color ||
                !(vertex.u >= 0 && vertex.u <= 1 && vertex.v >= 0 && vertex.v <= 1) ||
                !(std::abs(double(vertex.x) - originX) <= maxRelativeCoordinate &&
                  std::abs(double(vertex.y) - originY) <= maxRelativeCoordinate)) return false;
        }
        if (first.u != original[2].u || original[1].u != original[3].u ||
            first.v != original[1].v || original[2].v != original[3].v) return false;
        const float deltaU = original[1].u - first.u;
        const float deltaV = original[2].v - first.v;
        if (deltaU == 0 || deltaV == 0) return false;

        const auto crop = FractionBounds(image, {first.u, first.v, original[1].u, original[2].v});
        const double retained = (crop[2] - crop[0]) * (crop[3] - crop[1]);
        if (retained <= 0 || retained > 0.85) return false;

        const double x = Snap(double(first.x) - originX);
        const double y = Snap(double(first.y) - originY);
        const double ux = Snap(double(original[1].x) - originX) - x;
        const double uy = Snap(double(original[1].y) - originY) - y;
        const double vx = Snap(double(original[2].x) - originX) - x;
        const double vy = Snap(double(original[2].y) - originY) - y;
        const double x3 = Snap(double(original[3].x) - originX);
        const double y3 = Snap(double(original[3].y) - originY);
        const double residualX = x3 - (x + ux + vx);
        const double residualY = y3 - (y + uy + vy);
        const double determinant = ux * vy - uy * vx;
        if (std::abs(determinant) < 512) return false;

        if (residualX != 0 || residualY != 0) {
            // Rounding may move the fourth vertex by one subpixel. Preserve each
            // original triangle's interpolation plane across that diagonal.
            constexpr double oneSubpixel = 1. / 256;
            if (std::abs(residualX) > oneSubpixel || std::abs(residualY) > oneSubpixel) return false;
            const Plane firstPlane{x, y, ux, uy, vx, vy};
            const Plane secondPlane{x3, y3, ux + residualX, uy + residualY, vx + residualX, vy + residualY};
            const double otherArea = secondPlane.Determinant();
            if (otherArea * determinant <= 0 || std::abs(otherArea) < 512) return false;
            return SplitCrop(crop, first, firstPlane, secondPlane, originX, originY, deltaU, deltaV, mesh);
        }

        const double inverseDeterminant = 1 / determinant;
        output = original;
        for (std::size_t i = 0; i < output.size(); ++i) {
            const double u = crop[(i & 1) ? 2 : 0], v = crop[(i & 2) ? 3 : 1];
            const double croppedX = Snap(x + u * ux + v * vx);
            const double croppedY = Snap(y + u * uy + v * vy);
            const double dx = croppedX - x, dy = croppedY - y;
            auto& vertex = output[i];
            // Use the original interpolation plane at the snapped position.
            vertex.x = float(croppedX + originX);
            vertex.y = float(croppedY + originY);
            vertex.u = float(first.u + (dx * vy - dy * vx) * inverseDeterminant * deltaU);
            vertex.v = float(first.v + (ux * dy - uy * dx) * inverseDeterminant * deltaV);
        }
        return true;
    }

private:
    using UvRect = std::array<float, 4>;
    using Fractions = std::array<double, 4>;
    static constexpr double maxRelativeCoordinate = 262144;

    struct Plane {
        double x, y, ux, uy, vx, vy;
        double Determinant() const { return ux * vy - uy * vx; }
    };
    struct Corner {
        double u, v;
        bool diagonal;
    };
    struct Piece {
        // One half-plane can turn a rectangle into at most five vertices.
        std::array<Corner, 5> corners;
        unsigned count = 0;
        void Add(Corner corner) { corners[count++] = corner; }
    };

    static bool SplitCrop(const Fractions& crop, const Vertex& original, const Plane& first,
                          const Plane& second, std::uint32_t originX, std::uint32_t originY,
                          float deltaU, float deltaV, Mesh& mesh)
    {
        const std::array<Corner, 4> rectangle{{
            {crop[0], crop[1], false}, {crop[2], crop[1], false},
            {crop[2], crop[3], false}, {crop[0], crop[3], false}
        }};
        std::array<Piece, 2> parts;
        // In normalized quad coordinates, both input triangles meet at u + v = 1.
        for (unsigned i = 0; i < rectangle.size(); ++i) {
            auto corner = rectangle[i];
            const auto next = rectangle[(i + 1) % rectangle.size()];
            const double side = corner.u + corner.v - 1;
            const double nextSide = next.u + next.v - 1;
            corner.diagonal = side == 0;
            if (side <= 0) parts[0].Add(corner);
            if (side >= 0) parts[1].Add(corner);
            if ((side < 0 && nextSide > 0) || (side > 0 && nextSide < 0)) {
                const auto intersection = corner.u == next.u ? Corner{corner.u, 1 - corner.u, true}
                                                              : Corner{1 - corner.v, corner.v, true};
                parts[0].Add(intersection);
                parts[1].Add(intersection);
            }
        }

        for (unsigned side = 0; side < parts.size(); ++side) {
            const auto& piece = parts[side];
            if (piece.count < 3) continue;
            const auto& plane = side ? second : first;
            const double baseUv = side ? 1 : 0;
            const double inverse = 1 / plane.Determinant();
            const auto baseVertex = mesh.vertexCount;
            for (unsigned i = 0; i < piece.count; ++i) {
                const auto& corner = piece.corners[i];
                // Snap shared vertices from the same original edge for both pieces.
                const double x = corner.diagonal ? Snap(first.x + first.vx + corner.u * (first.ux - first.vx))
                    : Snap(plane.x + (corner.u - baseUv) * plane.ux + (corner.v - baseUv) * plane.vx);
                const double y = corner.diagonal ? Snap(first.y + first.vy + corner.u * (first.uy - first.vy))
                    : Snap(plane.y + (corner.u - baseUv) * plane.uy + (corner.v - baseUv) * plane.vy);
                const double dx = x - plane.x, dy = y - plane.y;
                const double u = baseUv + (dx * plane.vy - dy * plane.vx) * inverse;
                const double v = baseUv + (plane.ux * dy - plane.uy * dx) * inverse;
                auto& vertex = mesh.vertices[mesh.vertexCount++];
                vertex = original;
                vertex.x = float(x + originX);
                vertex.y = float(y + originY);
                vertex.u = float(original.u + u * deltaU);
                vertex.v = float(original.v + v * deltaV);
            }
            // The original indexed quad reverses the second triangle's winding.
            for (unsigned i = 1; i + 1 < piece.count; ++i) {
                mesh.indices[mesh.indexCount++] = std::uint16_t(baseVertex);
                mesh.indices[mesh.indexCount++] = std::uint16_t(baseVertex + i + side);
                mesh.indices[mesh.indexCount++] = std::uint16_t(baseVertex + i + 1 - side);
            }
        }
        return mesh.indexCount != 0;
    }

    static int WrapHalo(int coordinate, int extent)
    {
        if (coordinate < 0) return extent - 1;
        return coordinate == extent ? 0 : coordinate;
    }

    static double Snap(double value)
    {
        // Match the screen shader's ties-to-even rounding on its subpixel grid.
        const double scaled = value * 256;
        int snapped = int(scaled);
        const double remainder = scaled - snapped;
        if (remainder > .5 || (remainder == .5 && (snapped & 1))) ++snapped;
        if (remainder < -.5 || (remainder == -.5 && (snapped & 1))) --snapped;
        return snapped / 256.;
    }

    Fractions FractionBounds(const Argb4444Image& image, const UvRect& uv)
    {
        if (version_ != image.version) {
            version_ = image.version;
            bounds_.clear();
        }
        if (const auto it = bounds_.find(uv); it != bounds_.end()) return it->second;

        constexpr Fractions full{0, 0, 1, 1};
        const int width = int(image.width), height = int(image.height);
        const int left = int(std::floor(std::min(uv[0], uv[2]) * image.width));
        const int top = int(std::floor(std::min(uv[1], uv[3]) * image.height));
        const int right = int(std::ceil(std::max(uv[0], uv[2]) * image.width));
        const int bottom = int(std::ceil(std::max(uv[1], uv[3]) * image.height));
        if (bounds_.size() >= 128 || std::int64_t(right - left) * (bottom - top) > 65536) return full;

        int minX = right, minY = bottom, maxX = left, maxY = top;
        // The halo covers linear filter taps, including repeats at atlas edges.
        for (int y = top - 1; y <= bottom; ++y) {
            const auto* row = image.pixels + std::size_t(WrapHalo(y, height)) * image.pitch;
            for (int x = left - 1; x <= right; ++x) {
                std::uint16_t texel;
                std::memcpy(&texel, row + std::size_t(WrapHalo(x, width)) * 2, sizeof texel);
                if (!(texel & 0xf000)) continue;
                minX = std::min(minX, x);
                minY = std::min(minY, y);
                maxX = std::max(maxX, x + 1);
                maxY = std::max(maxY, y + 1);
            }
        }

        Fractions crop = full;
        if (minX < maxX && minY < maxY) {
            const auto toFraction = [](float edge, float origin, float range) {
                return std::clamp((double(edge) - origin) / range, 0., 1.);
            };
            const float du = uv[2] - uv[0], dv = uv[3] - uv[1];
            const auto u = std::minmax({toFraction(float(minX - 1) / width, uv[0], du),
                                        toFraction(float(maxX + 1) / width, uv[0], du)});
            const auto v = std::minmax({toFraction(float(minY - 1) / height, uv[1], dv),
                                        toFraction(float(maxY + 1) / height, uv[1], dv)});
            crop = {u.first, v.first, u.second, v.second};
        }
        return bounds_.emplace(uv, crop).first->second;
    }

    std::uint32_t version_ = ~0u;
    std::map<UvRect, Fractions> bounds_;
};

static_assert(sizeof(Argb4444QuadCrop::Vertex) == 28);

}  // namespace eagler::presentation
