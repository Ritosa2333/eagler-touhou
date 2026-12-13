#include ".\stdfile.h"
#include <stdio.h>
#include <string.h>

namespace th5w{

CSTDFile::CSTDFile(unsigned char *content,int len)
{
	m_content=content;
	m_contentLen=len;
	Parse();
}

CSTDFile::~CSTDFile(void)
{
}

void CSTDFile::Parse()
{
	static char kEmptyString[]="";
	m_stageName=kEmptyString;
	m_stageBGMName=kEmptyString;
	m_stageBossBGMName=kEmptyString;

	if (!m_content || m_contentLen < 4)
	{
		m_nBGBlockIdx=0;
		m_pBGBlockIdxArray=NULL;
		m_nBGScroolSpeed=0;
		m_pBGScrollSpeedArray=NULL;
		m_nEnemyType=0;
		m_pEnemyTable=NULL;
		return;
	}

	// TH04 STD format: u16 payloadBytes, immediately followed by u8 mapCount, u8 sectionID[mapCount]
	// (no 3 NUL-terminated stage/BGM title strings as in TH05).
	unsigned char *ptr=m_content+2;
	m_nBGBlockIdx=*ptr;
	m_pBGBlockIdxArray=ptr+1;
	ptr+=1+m_nBGBlockIdx;
	m_nBGScroolSpeed=*ptr;
	m_pBGScrollSpeedArray=ptr+1;
	ptr+=1+m_nBGScroolSpeed;

	m_nEnemyType=*ptr;
	ptr++;
	for (int i=0;i<m_nEnemyType;i++)
	{
		m_enemyScriptLen.push_back(*ptr);
		m_enemyScript.push_back(ptr+1);
		ptr+=(*ptr)+1;
	}
	ptr++;
	m_pEnemyTable=ptr;
}

}
