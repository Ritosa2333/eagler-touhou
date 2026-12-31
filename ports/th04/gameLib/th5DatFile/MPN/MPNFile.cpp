#include ".\mpnfile.h"
#include <stdio.h>
#include <string.h>

namespace th5w{

CMPNFile::CMPNFile(unsigned char *content,int contentLen)
{
	m_content=content;
	m_contentLen=contentLen;
	m_bValidFormat=ParseHeader();
}

CMPNFile::~CMPNFile(void)
{
}

bool CMPNFile::ParseHeader()
{
	if (m_contentLen<54||m_content[0]!='M'||m_content[1]!='P'||m_content[2]!='T'||m_content[3]!='N')
		return false;
	// TH04/TH02 MPN header: byte 4 is countMinus1 (byte 5 is unused).
	int count=(int)m_content[4]+1;
	int maxCount=(m_contentLen-54)/128;
	if (count>maxCount) count=maxCount;
	m_nImage=count;
	memcpy(m_palette,m_content+6,48);

	return true;
}

bool CMPNFile::ExtractImageAndPalette(unsigned char *outImage, unsigned char *outPalette,int recordIdx)
{
	if (outPalette!=NULL)
		memcpy(outPalette,m_palette,48);
	if (recordIdx<0||recordIdx>=m_nImage)
		return false;

	memset(outImage,0,1024);
	unsigned char *ptr=m_content+6+48+recordIdx*128;
	for (int bitplane=0;bitplane<4;bitplane++)
	{
		for (int i=0;i<256;i++)
		{
			int v=ptr[30-i/16*2+i%16/8]&(1<<(7-i%8));
			if (v!=0)
				outImage[i*4]|=(1<<bitplane);
		}
		ptr+=32;
	}
	// ReC98 libs/master.lib/palette_show.asm: PC-98 DAC uses the upper 4 bits.
	const auto dac4 = [](unsigned char c) -> unsigned char {
		const unsigned int v4 = c >> 4;
		const unsigned int dac = (v4 << 2) | (v4 >> 2);
		return static_cast<unsigned char>((dac << 2) | (dac >> 4));
	};
	for (int i=0;i<256;i++)
	{
		const int ci=outImage[i*4]*3;
		outImage[i*4+3]=255;
		outImage[i*4+2]=dac4(m_palette[ci+2]);
		outImage[i*4+1]=dac4(m_palette[ci+1]);
		outImage[i*4]=dac4(m_palette[ci]);

	}

	return true;
}

}
