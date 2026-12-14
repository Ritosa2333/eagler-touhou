#pragma once

namespace th5w {
// Presentation-only EGC copy; never modifies actor coordinates or RNG state.
class CPlayfieldShake {
	unsigned int m_texture = 0;
public:
	~CPlayfieldShake();
	void Draw(int left, int top, int dx, int dy);
};
}
