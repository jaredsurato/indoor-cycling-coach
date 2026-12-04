// Draw a switchback over elevation contours. Resize from CSS pixels for sharp lines.
export function drawCover(canvas) {
  const draw = () => {
    const {width:w, height:h} = canvas.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const c = canvas.getContext('2d');
    c.scale(scale,scale);
    c.translate(w * (w < 600 ? .98 : .78),h * .52);
    c.scale(h / 230,h / 230);
    c.rotate(-.15);
    for (let ring = 1; ring < 48; ring++) {
      c.beginPath();
      for (let j=0; j<=240; j++) {
        const t = j * Math.PI / 120;
        const r = ring * 6.6 + 7 * Math.sin(3*t + ring*.06) + 3 * Math.cos(5*t);
        const x = Math.cos(t)*r*1.48, y = Math.sin(t)*r*.72;
        if (!j) c.moveTo(x,y); else c.lineTo(x,y);
      }
      c.closePath(); c.strokeStyle = ring % 4 ? '#ffffff28' : '#ffffff49'; c.stroke();
    }
    c.globalAlpha = w < 600 ? .60 : 1;
    c.lineWidth = 5; c.lineJoin = c.lineCap = 'round'; c.strokeStyle = '#cfff71';
    c.beginPath(); c.moveTo(-115,142); c.bezierCurveTo(-120,110,-128,84,-91,71);
    c.lineTo(67,35); c.bezierCurveTo(92,28,86,14,56,16); c.lineTo(-57,22);
    c.bezierCurveTo(-96,26,-98,9,-60,1); c.lineTo(38,-20);
    c.bezierCurveTo(63,-26,59,-38,31,-37); c.lineTo(-17,-37);
    c.bezierCurveTo(-44,-37,-41,-48,-21,-55); c.lineTo(37,-78); c.stroke();
    c.beginPath(); c.arc(37,-78,5,0,Math.PI*2); c.fillStyle='#1939d1'; c.fill(); c.lineWidth=3; c.stroke();
  };
  new ResizeObserver(draw).observe(canvas);
}
