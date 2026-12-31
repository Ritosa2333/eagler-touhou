#pragma once
#include <stdint.h>

namespace th5w {
class CStage;

class CSummary
{
friend class CStage;
protected:
	CStage *m_pStage;
	bool m_bRunning;
	int m_curFrame;
	struct Snapshot {
		bool allClear, extra;
		uint32_t components[5], raw, bonus;
		uint8_t pointCount;
		int modifiers[3];
		bool red[3];
	} m_snapshot;

public:
	void Run();
	__forceinline void Stop() { m_bRunning=false; }
	void Initialize();
	void Step();
	void Draw(bool allClearFront=false);

protected:
	void CaptureSnapshot();
	Snapshot BuildSnapshot() const;
	uint32_t ApplyModifiers(Snapshot& snapshot) const;
	void DrawSnapshot(const Snapshot& snapshot);
	void DrawRow(char* text, int row, uint32_t value);
	void DrawScore(uint32_t value, int row);
	void DrawItem(int textIdx, int row, bool useRed);

public:
	CSummary(CStage *pStage);
	~CSummary(void);
};
}
