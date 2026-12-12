export interface SamplePhoto {
  id: string;
  label: string;
  subtitle: string;
  buildDataUrl: () => string;
}

function drawMountainSunrise(): string {
  const c = document.createElement('canvas');
  c.width = 800;
  c.height = 1000;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  // Sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 620);
  sky.addColorStop(0, '#2C3E58');
  sky.addColorStop(0.35, '#7E5E72');
  sky.addColorStop(0.68, '#DA825F');
  sky.addColorStop(1, '#F5CE8B');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 800, 1000);

  // Soft sun halo
  const halo = ctx.createRadialGradient(420, 410, 20, 420, 410, 260);
  halo.addColorStop(0, 'rgba(255, 245, 210, 0.95)');
  halo.addColorStop(0.35, 'rgba(249, 206, 126, 0.55)');
  halo.addColorStop(1, 'rgba(249, 206, 126, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 120, 800, 560);

  // Sun disc
  ctx.fillStyle = '#FFF5D6';
  ctx.beginPath();
  ctx.arc(420, 410, 64, 0, Math.PI * 2);
  ctx.fill();

  // Clouds
  ctx.fillStyle = '#F2B28A';
  ctx.beginPath();
  ctx.ellipse(200, 240, 130, 26, 0, 0, Math.PI * 2);
  ctx.ellipse(270, 226, 85, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#E0977B';
  ctx.beginPath();
  ctx.ellipse(610, 190, 115, 22, 0, 0, Math.PI * 2);
  ctx.ellipse(540, 204, 70, 16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Far mountain ridge
  ctx.fillStyle = '#6A5B71';
  ctx.beginPath();
  ctx.moveTo(0, 520);
  ctx.lineTo(130, 405);
  ctx.lineTo(280, 470);
  ctx.lineTo(445, 390);
  ctx.lineTo(615, 455);
  ctx.lineTo(740, 385);
  ctx.lineTo(800, 425);
  ctx.lineTo(800, 1000);
  ctx.lineTo(0, 1000);
  ctx.closePath();
  ctx.fill();

  // Mid misty ridge
  ctx.fillStyle = '#4B5763';
  ctx.beginPath();
  ctx.moveTo(0, 600);
  ctx.lineTo(190, 470);
  ctx.lineTo(350, 555);
  ctx.lineTo(560, 468);
  ctx.lineTo(710, 540);
  ctx.lineTo(800, 510);
  ctx.lineTo(800, 1000);
  ctx.lineTo(0, 1000);
  ctx.closePath();
  ctx.fill();

  // Valley mist band
  const mist = ctx.createLinearGradient(0, 560, 0, 690);
  mist.addColorStop(0, 'rgba(246, 225, 198, 0.5)');
  mist.addColorStop(1, 'rgba(246, 225, 198, 0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 560, 800, 150);

  // Foreground hills
  ctx.fillStyle = '#2F4842';
  ctx.beginPath();
  ctx.moveTo(0, 690);
  ctx.quadraticCurveTo(220, 610, 430, 700);
  ctx.quadraticCurveTo(640, 615, 800, 665);
  ctx.lineTo(800, 1000);
  ctx.lineTo(0, 1000);
  ctx.closePath();
  ctx.fill();

  // Alpine lake
  const lake = ctx.createLinearGradient(0, 710, 0, 960);
  lake.addColorStop(0, '#E8A87C');
  lake.addColorStop(0.45, '#597482');
  lake.addColorStop(1, '#263B42');
  ctx.fillStyle = lake;
  ctx.beginPath();
  ctx.moveTo(110, 1000);
  ctx.quadraticCurveTo(290, 820, 390, 725);
  ctx.lineTo(495, 725);
  ctx.quadraticCurveTo(560, 820, 690, 1000);
  ctx.closePath();
  ctx.fill();

  // Sun reflection ripples
  ctx.fillStyle = '#F9DC9A';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(408 - i * 8, 748 + i * 28, 48 + i * 16, 7);
  }

  // Pine silhouettes on left & right banks
  const drawPine = (px: number, py: number, scale: number, col: string) => {
    ctx.fillStyle = col;
    for (let t = 0; t < 3; t++) {
      ctx.beginPath();
      ctx.moveTo(px, py - (95 - t * 24) * scale);
      ctx.lineTo(px - (34 - t * 6) * scale, py - (30 - t * 22) * scale);
      ctx.lineTo(px + (34 - t * 6) * scale, py - (30 - t * 22) * scale);
      ctx.closePath();
      ctx.fill();
    }
  };
  drawPine(70, 845, 1.5, '#1D2E29');
  drawPine(145, 895, 1.25, '#223832');
  drawPine(690, 870, 1.45, '#1D2E29');
  drawPine(755, 920, 1.2, '#162420');

  return c.toDataURL('image/png');
}

function drawBotanicalVase(): string {
  const c = document.createElement('canvas');
  c.width = 800;
  c.height = 1000;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  // Warm linen backdrop
  const bg = ctx.createLinearGradient(0, 0, 800, 1000);
  bg.addColorStop(0, '#EFE5D5');
  bg.addColorStop(1, '#D8C7AF');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 800, 1000);

  // Decorative arch
  ctx.fillStyle = '#E1D2BE';
  ctx.beginPath();
  ctx.arc(400, 390, 290, Math.PI, 0);
  ctx.lineTo(690, 790);
  ctx.lineTo(110, 790);
  ctx.closePath();
  ctx.fill();

  // Table surface
  ctx.fillStyle = '#B49474';
  ctx.fillRect(0, 770, 800, 230);
  ctx.fillStyle = '#997A5C';
  ctx.beginPath();
  ctx.ellipse(425, 845, 190, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Stems & leaves
  ctx.strokeStyle = '#385C47';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  const stems: Array<[number, number, number, number]> = [
    [390, 560, 265, 295],
    [405, 560, 410, 220],
    [420, 560, 545, 310],
    [380, 560, 215, 435],
    [430, 560, 585, 445]
  ];
  for (const [x0, y0, x1, y1] of stems) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2, y0 - 110, x1, y1);
    ctx.stroke();
  }

  const drawLeaf = (x: number, y: number, rx: number, ry: number, rot: number, col: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawLeaf(280, 470, 82, 30, -0.55, '#4A755B');
  drawLeaf(525, 475, 86, 30, 0.55, '#3E654E');
  drawLeaf(325, 395, 65, 24, -0.95, '#628E72');
  drawLeaf(495, 380, 68, 25, 0.9, '#558064');

  // Tulip blooms
  const drawTulip = (x: number, y: number, s: number, rot: number, c1: string, c2: string, c3: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(s, s);
    ctx.fillStyle = c3;
    ctx.beginPath();
    ctx.ellipse(0, -18, 38, 62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c1;
    ctx.beginPath();
    ctx.ellipse(-28, -5, 32, 56, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c2;
    ctx.beginPath();
    ctx.ellipse(28, -5, 32, 56, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawTulip(262, 285, 1.05, -0.35, '#CE5A45', '#E27A62', '#F2A388');
  drawTulip(410, 210, 1.25, 0.04, '#D98E34', '#EAA94E', '#F7CE7E');
  drawTulip(545, 300, 1.08, 0.35, '#B7434D', '#D26068', '#EB9396');
  drawTulip(210, 425, 0.85, -0.68, '#E0A33F', '#F0BF60', '#FAE09B');
  drawTulip(588, 435, 0.88, 0.65, '#C85B47', '#E27D67', '#F2A993');

  // Ceramic vase
  const vase = ctx.createLinearGradient(255, 540, 545, 840);
  vase.addColorStop(0, '#3C5E6B');
  vase.addColorStop(0.45, '#598290');
  vase.addColorStop(1, '#263F49');
  ctx.fillStyle = vase;
  ctx.beginPath();
  ctx.moveTo(335, 545);
  ctx.lineTo(465, 545);
  ctx.quadraticCurveTo(475, 610, 525, 680);
  ctx.quadraticCurveTo(548, 790, 462, 842);
  ctx.lineTo(338, 842);
  ctx.quadraticCurveTo(252, 790, 275, 680);
  ctx.quadraticCurveTo(325, 610, 335, 545);
  ctx.closePath();
  ctx.fill();

  // Terracotta band on vase
  ctx.fillStyle = '#D97C56';
  ctx.fillRect(286, 708, 228, 34);
  ctx.fillStyle = '#F3DFC1';
  ctx.fillRect(292, 748, 216, 12);

  // Two oranges beside vase
  ctx.fillStyle = '#DF7B2D';
  ctx.beginPath();
  ctx.arc(215, 825, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#F2A354';
  ctx.beginPath();
  ctx.arc(202, 810, 16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E58E35';
  ctx.beginPath();
  ctx.arc(595, 835, 38, 0, Math.PI * 2);
  ctx.fill();

  return c.toDataURL('image/png');
}

function drawCoastalLighthouse(): string {
  const c = document.createElement('canvas');
  c.width = 1000;
  c.height = 800;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  const sky = ctx.createLinearGradient(0, 0, 0, 480);
  sky.addColorStop(0, '#2F5C7E');
  sky.addColorStop(0.55, '#6FA2BC');
  sky.addColorStop(1, '#F2D2A9');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1000, 480);

  // Clouds
  ctx.fillStyle = '#FBF2E6';
  ctx.beginPath();
  ctx.ellipse(240, 165, 130, 34, 0, 0, Math.PI * 2);
  ctx.ellipse(315, 145, 90, 30, 0, 0, Math.PI * 2);
  ctx.ellipse(790, 195, 120, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ocean
  const sea = ctx.createLinearGradient(0, 465, 0, 800);
  sea.addColorStop(0, '#2A627A');
  sea.addColorStop(0.5, '#1D495E');
  sea.addColorStop(1, '#123140');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 465, 1000, 335);

  // Waves
  ctx.fillStyle = '#9BC2CC';
  ctx.fillRect(80, 535, 180, 10);
  ctx.fillRect(360, 580, 210, 12);
  ctx.fillRect(140, 665, 290, 14);
  ctx.fillRect(720, 620, 190, 11);

  // Sailboat
  ctx.fillStyle = '#FAF5EC';
  ctx.beginPath();
  ctx.moveTo(220, 485);
  ctx.lineTo(220, 360);
  ctx.lineTo(295, 485);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#E6C296';
  ctx.beginPath();
  ctx.moveTo(212, 485);
  ctx.lineTo(212, 395);
  ctx.lineTo(165, 485);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#733828';
  ctx.beginPath();
  ctx.moveTo(150, 488);
  ctx.lineTo(310, 488);
  ctx.lineTo(286, 514);
  ctx.lineTo(174, 514);
  ctx.closePath();
  ctx.fill();

  // Rocky cliff
  ctx.fillStyle = '#5F544D';
  ctx.beginPath();
  ctx.moveTo(470, 800);
  ctx.lineTo(540, 535);
  ctx.lineTo(665, 470);
  ctx.lineTo(875, 460);
  ctx.lineTo(1000, 495);
  ctx.lineTo(1000, 800);
  ctx.closePath();
  ctx.fill();

  // Grass cap
  ctx.fillStyle = '#5C7B4F';
  ctx.beginPath();
  ctx.moveTo(575, 515);
  ctx.quadraticCurveTo(735, 430, 1000, 485);
  ctx.lineTo(1000, 540);
  ctx.lineTo(555, 545);
  ctx.closePath();
  ctx.fill();

  // Lighthouse tower
  ctx.fillStyle = '#F7F2E8';
  ctx.beginPath();
  ctx.moveTo(645, 480);
  ctx.lineTo(670, 190);
  ctx.lineTo(750, 190);
  ctx.lineTo(775, 480);
  ctx.closePath();
  ctx.fill();

  // Red stripes
  ctx.fillStyle = '#C44536';
  ctx.beginPath();
  ctx.moveTo(662, 280);
  ctx.lineTo(758, 280);
  ctx.lineTo(764, 345);
  ctx.lineTo(656, 345);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(651, 405);
  ctx.lineTo(769, 405);
  ctx.lineTo(774, 460);
  ctx.lineTo(646, 460);
  ctx.closePath();
  ctx.fill();

  // Lantern room & dome
  ctx.fillStyle = '#FFE48F';
  ctx.fillRect(676, 140, 68, 50);
  ctx.fillStyle = '#243038';
  ctx.fillRect(664, 186, 92, 12);
  ctx.beginPath();
  ctx.arc(710, 140, 36, Math.PI, 0);
  ctx.fill();

  // Keeper cottage
  ctx.fillStyle = '#F2E8DA';
  ctx.fillRect(772, 415, 130, 72);
  ctx.fillStyle = '#A84234';
  ctx.beginPath();
  ctx.moveTo(760, 418);
  ctx.lineTo(837, 368);
  ctx.lineTo(916, 418);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#314957';
  ctx.fillRect(805, 438, 24, 24);
  ctx.fillRect(855, 438, 24, 24);

  return c.toDataURL('image/png');
}

export const SAMPLE_PHOTOS: SamplePhoto[] = [
  {
    id: 'ghats-sunrise',
    label: 'Misty Peak Sunrise',
    subtitle: 'Landscape · Portrait crop',
    buildDataUrl: drawMountainSunrise
  },
  {
    id: 'botanical-tulips',
    label: 'Botanical Tulips',
    subtitle: 'Still life · Warm tones',
    buildDataUrl: drawBotanicalVase
  },
  {
    id: 'coastal-lighthouse',
    label: 'Coastal Lighthouse',
    subtitle: 'Scenic · Crisp edges',
    buildDataUrl: drawCoastalLighthouse
  }
];
