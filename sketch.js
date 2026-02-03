const GRID_W = 16;
const GRID_H = 12;
const MOTION_STEP = 1;
let motionSens = 35;
const VOICE_RELEASE = 0.18;
const TRIGGER_PROB_BASE = 0.02;
const MAX_VOICES = 64;

const PARTICLE_COUNT = 180;
const PARTICLE_LIFE = 80;

let cam;
let prevFrame;
let cellW, cellH;
let grid = [];

let voices = [];
let scaleNotes = [];

let particles = [];
let showCam = false;
let debug = false;

let playing = false;

function setup() {
  createCanvas(960, 640);
  pixelDensity(1);

  cam = createCapture(VIDEO);
  cam.size(width, height);
  cam.hide();
  prevFrame = createImage(width, height);

  cellW = floor(width / GRID_W);
  cellH = floor(height / GRID_H);

  let baseMidi = 48;
  let pent = [0, 2, 4, 7, 9];
  for (let o = 0; o < 4; o++) {
    for (let p of pent) {
      scaleNotes.push(midiToFreq(baseMidi + p + o * 12));
    }
  }

  for (let i = 0; i < MAX_VOICES; i++) {
    voices.push(makeVoice());
  }

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    particles.push({
      x: random(width),
      y: random(height),
      vx: 0,
      vy: 0,
      life: random(PARTICLE_LIFE)
    });
  }

  textSize(14);
  textAlign(LEFT, TOP);
  noLoop();
}

function makeVoice() {
  let osc = new p5.Oscillator('sawtooth');
  osc.amp(0);
  osc.start();
  let env = new p5.Envelope();
  env.setADSR(0.001, 0.02, 0.2, VOICE_RELEASE);
  env.setRange(0.8, 0);

  return { osc: osc, env: env, busy: false, lastUsed: 0 };
}

function mousePressed() {
  if (!playing) {
    userStartAudio();
    playing = true;
    loop();
  }
}

function keyPressed() {
  if (key === 'c' || key === 'C') showCam = !showCam;
  if (key === 'd' || key === 'D') debug = !debug;
  if (key === 'q' || key === 'Q') motionSens = max(1, motionSens - 2);
  if (key === 'e' || key === 'E') motionSens += 2;
}

function draw() {
  background(20);

  cam.loadPixels();
  if (cam.pixels.length === 0) return;

  prevFrame.loadPixels();
  grid = [];

  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      let x0 = gx * cellW;
      let y0 = gy * cellH;
      let x1 = min(width, x0 + cellW);
      let y1 = min(height, y0 + cellH);

      let bTL = sampleBrightness(x0 + 2, y0 + 2);
      let bTR = sampleBrightness(x1 - 2, y0 + 2);
      let bBL = sampleBrightness(x0 + 2, y1 - 2);
      let bBR = sampleBrightness(x1 - 2, y1 - 2);

      let pTL = prevBrightness(x0 + 2, y0 + 2);
      let pTR = prevBrightness(x1 - 2, y0 + 2);
      let pBL = prevBrightness(x0 + 2, y1 - 2);
      let pBR = prevBrightness(x1 - 2, y1 - 2);

      let dx = ((bTR - pTR) + (bBR - pBR) - (bTL - pTL) - (bBL - pBL));
      let dy = ((bBL - pBL) + (bBR - pBR) - (bTL - pTL) - (bTR - pTR));

      let mag = sqrt(dx * dx + dy * dy);

      if (mag < motionSens * 0.1) {
        dx = dy = mag = 0;
      }

      grid.push({
        gx: gx,
        gy: gy,
        x: x0 + cellW / 2,
        y: y0 + cellH / 2,
        dx: dx,
        dy: dy,
        mag: mag
      });
    }
  }

  prevFrame.copy(cam, 0, 0, width, height, 0, 0, width, height);
  prevFrame.updatePixels();

  if (showCam) {
    image(cam, 0, 0, width, height);
    tint(255, 180);
  } else {
    noTint();
  }

  drawFlowFieldAndParticles();

  for (let i = 0; i < grid.length; i++) {
    let c = grid[i];

    if (c.mag > 0) {
      let prob = constrain(map(c.mag, 0, 2000, 0.01, 0.55), 0.01, 0.9);
      prob *= TRIGGER_PROB_BASE * 60;

      if (random() < prob) {
        let v = reserveVoice();
        if (v) {
          let angle = atan2(c.dy, c.dx);
          let t = map(angle, -PI, PI, 0, 1);
          let idx = floor(t * scaleNotes.length) % scaleNotes.length;
          
          if (random() < 0.2) idx = floor(random(scaleNotes.length));
          
          let freq = scaleNotes[idx];
          v.osc.freq(freq);
          
          let amp = constrain(map(c.mag, 0, 2000, 0.05, 0.7), 0.05, 0.9);
          v.env.setRange(amp, 0);
          v.env.play(v.osc);
          v.lastUsed = millis();
          v.busy = true;
        }
      }
    }
  }

  for (let v of voices) {
    if (v.busy && millis() - v.lastUsed > 800) {
      v.busy = false;
    }
  }

  if (debug) {
    fill(255);
    noStroke();
    text('GridFlow Ensemble — debug on\nGrid: ' + GRID_W + 'x' + GRID_H + '\nMotion Sens: ' + motionSens, 8, 8);
  } else {
    fill(255, 160);
    noStroke();
    text('GridFlow Ensemble — move in front of the camera to conduct', 12, 12);
    text('Press C to show camera, D to toggle debug, Q/E to change sensitivity', 12, 32);
  }
}

function sampleBrightness(x, y) {
  x = constrain(floor(x), 0, width - 1);
  y = constrain(floor(y), 0, height - 1);
  let i = (x + y * width) * 4;
  let r = cam.pixels[i],
    g = cam.pixels[i + 1],
    b = cam.pixels[i + 2];
  return (r + g + b) / 3;
}

function prevBrightness(x, y) {
  x = constrain(floor(x), 0, width - 1);
  y = constrain(floor(y), 0, height - 1);
  let i = (x + y * width) * 4;
  let r = prevFrame.pixels[i],
    g = prevFrame.pixels[i + 1],
    b = prevFrame.pixels[i + 2];
  return (r + g + b) / 3;
}

function reserveVoice() {
  for (let v of voices) {
    if (!v.busy) {
      return v;
    }
  }
  return null;
}

function drawFlowFieldAndParticles() {
  strokeWeight(2);
  for (let c of grid) {
    push();
    translate(c.x, c.y);
    if (c.mag > 0) {
      let ang = atan2(c.dy, c.dx);
      let len = map(c.mag, 0, 2000, 4, min(cellW, cellH));
      stroke(120, map(c.mag, 0, 2000, 180, 255), 200, 200);
      line(0, 0, cos(ang) * len, sin(ang) * len);
      push();
      translate(cos(ang) * len, sin(ang) * len);
      rotate(ang);
      triangle(0, 0, -4, -3, -4, 3);
      pop();
    } else {
      stroke(60, 90);
      line(0, 0, 0, 0);
    }
    pop();
  }

  for (let p of particles) {
    let gx = floor(constrain(p.x / cellW, 0, GRID_W - 1));
    let gy = floor(constrain(p.y / cellH, 0, GRID_H - 1));
    let idx = gy * GRID_W + gx;
    let c = grid[idx];
    
    if (c && c.mag > 0) {
      let vx = c.dx;
      let vy = c.dy;
      let m = sqrt(vx * vx + vy * vy) + 0.0001;
      p.vx += (vx / m) * 0.8;
      p.vy += (vy / m) * 0.8;
    } else {
      p.vx += random(-0.2, 0.2);
      p.vy += random(-0.2, 0.2);
    }

    p.x += p.vx;
    p.y += p.vy;
    p.vx *= 0.92;
    p.vy *= 0.92;

    if (p.x < 0) p.x = width;
    if (p.x > width) p.x = 0;
    if (p.y < 0) p.y = height;
    if (p.y > height) p.y = 0;

    let speed = sqrt(p.vx * p.vx + p.vy * p.vy);
    noStroke();
    fill(200, 180, map(speed, 0, 6, 80, 255));
    circle(p.x, p.y, map(speed, 0, 6, 2, 6));
  }
}