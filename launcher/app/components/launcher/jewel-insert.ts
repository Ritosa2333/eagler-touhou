export interface Insert {
  title: string;
  subtitle: string;
  gameId: string;
}

// The inner print is an illustration, shared by the flat viewer and the model.
export function printInsert({ title, subtitle, gameId }: Insert, cover: HTMLImageElement) {
  const booklet = document.createElement('canvas');
  const disc = document.createElement('canvas');
  const size = 1024;
  booklet.width = booklet.height = disc.width = disc.height = size;
  const page = booklet.getContext('2d');
  const label = disc.getContext('2d');
  if (!page || !label) return;

  const sample = document.createElement('canvas');
  sample.width = sample.height = 1;
  const pixel = sample.getContext('2d');
  pixel?.drawImage(cover, 0, 0, 1, 1);
  const [r,g,b] = pixel?.getImageData(0, 0, 1, 1).data ?? [90,65,112];
  const ink = (density: number) => `rgb(${r * density + 18} ${g * density + 8} ${b * density + 29})`;
  const tone = ink(.62);
  const dark = ink(.28);

  function circle(c: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, line = 0) {
    c.beginPath();
    c.arc(x,y,radius,0,2*Math.PI);
    if (line) {
      c.strokeStyle = color;
      c.lineWidth = line;
      c.stroke();
    } else {
      c.fillStyle = color;
      c.fill();
    }
  }

  for (const c of [page,label]) {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const gradient = c.createLinearGradient(0,0,size,size);
    gradient.addColorStop(0, c === page ? dark : '#180f21');
    gradient.addColorStop(.56, c === page ? tone : dark);
    gradient.addColorStop(1, c === page ? dark : '#130f17');
    c.fillStyle = gradient;
    c.fillRect(0,0,size,size);
    for (let i = 0; i < 28; i++) {
      circle(c,15,c === page ? 943 : 580,225+i*9,'#fbd2b542',1.4);
      circle(c,1040,c === page ? -130 : 250,310+i*10,'#fbd2b538',1.4);
    }
    c.fillStyle = '#ffedd6';
    c.font = c === page ? '600 36px serif' : '700 66px serif';
    c.fillText([...title].join(' '),512,c === page ? 600 : 220,830);
    c.fillStyle = '#f8dcbe';
    c.font = c === page ? 'italic 58px Georgia,serif' : 'italic 45px Georgia,serif';
    c.fillText(subtitle,512,c === page ? 774 : 294,830);
    c.font = '26px Georgia,serif';
    c.fillText(gameId,512,c === page ? 851 : 865);
  }

  page.strokeStyle = '#362835';
  page.lineWidth = 22;
  page.strokeRect(0,0,size,size);
  page.strokeStyle = '#edc69a91';
  page.lineWidth = 2;
  for (const d of [4,26,33]) page.strokeRect(d,d,size-2*d,size-2*d);
  circle(page,512,446,214,'#fbd4ad92',1.4);
  circle(page,512,446,218,'#fbd4ad47',1);
  for (let i=0; i<12; i++) {
    const a = i*Math.PI/6;
    circle(page,512+214*Math.cos(a),446+214*Math.sin(a),3.5,'#f8d3a5');
  }
  circle(page,512,422,116,'#f2d4ac');
  circle(page,552,389,110,tone);

  for (const r of [476,483,134,178]) circle(label,512,512,r,'#d4b299ab',2);
  for (let i=0; i<86; i++) {
    circle(label,(Math.sin(i*473.1)+1)*512,(Math.sin(i*338.8)+1)*512,(i%3)*.84+.4,'#f9e1ba95');
  }
  for (let i=-3; i<=3; i++) {
    const x=512+i*63;
    circle(label,x,767,17,'#f7dbb4');
    if (i) {
      label.save();
      label.clip();
      circle(label,x+Math.sign(i)*(29-Math.abs(i)*7),764,17,'#28182d');
      label.restore();
    }
  }
  return {booklet, disc};
}
