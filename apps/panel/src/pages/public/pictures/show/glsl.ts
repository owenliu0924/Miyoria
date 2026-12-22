// The two pictures of the show as shaders: the snowfield at night, and a card's picture coming out of
// the dark, first as lines of light and then in its own colours.

export const FULL_SCREEN = /* glsl */ `#version 300 es
in vec2 at;
void main() { gl_Position = vec4(at, 0., 1.); }`;

/** At most this many stars fall at once. */
export const MOST_STARS = 10;

/**
 * Places are in heights of the screen from the middle of the horizon: x to the right, y up. A star
 * is lit from its place, so everything around it takes its colour.
 */
export const NIGHT = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 size;
uniform float time, horizon, aurora, dim, count, zoom;
uniform vec2 focus, anchor;           // the place looked at, and where on the screen it is
uniform vec3 tint;
uniform vec4 place[${MOST_STARS}]; // x, y, light, length of the tail
uniform vec4 shine[${MOST_STARS}]; // colour, how far its light has spread since it landed (0: still falling)
uniform vec2 heading;
uniform vec4 her;                  // x, y of her feet, her height, which way she stands
uniform sampler2D grain, figure;
out vec4 colour;

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return textureLod(grain, (i + f + .5) / 256., 0.).r;
}
float hash(vec2 p) { return textureLod(grain, (floor(p) + .5) / 256., 0.).g; }

vec3 curtain(vec2 p, float k) {
  float bend = noise(vec2(p.x * 1.7 + k * 9., time * .045 + k)) - .5;
  float foot = .24 + k * .15 + bend * .3 + .035 * sin(p.x * 7. + time * .13 + k * 3.) + .02 * sin(p.x * 17. - time * .2 + k);
  float up = p.y - foot;
  float x = p.x + bend * .35;
  float ray = noise(vec2(x * 34. + k * 31., time * .22)) * .6 + noise(vec2(x * 90., time * .3 + k)) * .4;
  float thick = noise(vec2(x * 3. - time * .06, k * 5. + 2.));
  float v = smoothstep(-.012, .03, up) * exp(-max(up, 0.) * mix(11., 4.4, ray)) * smoothstep(.08, .95, thick);
  v *= .35 + ray * ray * 1.5;
  vec3 low = mix(vec3(.17, .74, .66), tint, .3), high = mix(vec3(.26, .3, .78), tint, .18);
  return mix(low, high, smoothstep(.0, .34, up)) * v;
}

vec3 heaven(vec2 p) {
  vec3 c = mix(vec3(.062, .105, .215), vec3(.012, .02, .06), smoothstep(-.02, .75, p.y));
  c += tint * .022 * exp(-max(p.y, 0.) * 7.);
  vec2 cell = p * 64.;
  float h = hash(cell);
  if (h > .9) {
    vec2 off = fract(cell) - .5 - (vec2(hash(cell + 17.), hash(cell + 41.)) - .5) * .7;
    float s = (h - .9) * 10.;
    c += vec3(.75, .85, 1.) * s * s * (.7 + .3 * sin(time * (.6 + s) + h * 90.)) * smoothstep(.13, .0, length(off)) * smoothstep(.03, .3, p.y);
  }
  return c + (curtain(p, 0.) + curtain(p, 1.) * .75 + curtain(p, 2.) * .5) * aurora;
}

/** The line of a drift, and the one behind it. */
float drift(float x, float k) {
  if (k < .5) return .012 + (noise(vec2(x * 3.1 + 4., 1.)) - .5) * .05;
  if (k < 1.5) return -.07 + (noise(vec2(x * 2.1 + 40., 5.)) - .5) * .085;
  return -.235 + (noise(vec2(x * 1.5 + 80., 9.)) - .5) * .13;
}

/** Light of the stars on the snow at p, seen flat. */
const float FLAT = 3.3;

vec3 lit(vec2 p) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < int(count); i++) {
    vec2 d = p - place[i].xy;
    // Before it lands the light comes from above, wide and weak.
    float over = max(place[i].y - drift(place[i].x, 1.), 0.);
    d.y = (d.y + over) * FLAT * (d.y + over > 0. ? 1.5 : 1.);
    float r = dot(d, d) + over * over * .5;
    sum += shine[i].rgb * place[i].z * (.0105 / (r + .012) * (1. - .6 * smoothstep(0., .5, over)) + .0011 / (r + .0009) * step(over, .02));
    if (shine[i].a > 0.) {
      float ring = length(vec2(p.x - place[i].x, (p.y - place[i].y) * FLAT)) - shine[i].a * .62;
      sum += shine[i].rgb * exp(-ring * ring * 900.) * (1. - shine[i].a) * (1. - shine[i].a) * 1.5;
    }
  }
  return sum;
}

vec3 snow(vec2 p, float k, float top) {
  float down = top - p.y;
  float near = k * .5;
  float wind = noise(vec2(p.x * mix(16., 7., near) + down * 9., down * mix(150., 60., near)));
  float soft = noise(vec2(p.x * 5. + k * 20., down * 14.));
  vec3 base = mix(vec3(.105, .165, .315), vec3(.05, .083, .18), near);
  base *= .74 + .3 * soft + .2 * wind;
  base += vec3(.055, .1, .15) * exp(-down * mix(110., 46., near));      // the edge catches the sky
  base += (vec3(.02, .1, .09) + tint * .04) * aurora * exp(-down * 7.);
  vec3 light = lit(p);
  light = light / (1. + light * .55);
  vec3 c = base + light * (.32 + .34 * wind + .24 * soft);
  // Single crystals.
  vec2 grid = p * vec2(260., 420.);
  float spark = hash(grid + k * 7.);
  float dot_ = smoothstep(.5, .1, length(fract(grid) - .5));
  return c + (light * 1.4 + .1) * smoothstep(.98, 1., spark) * dot_ * (.5 + .5 * sin(time * 2. + spark * 4000.)) * .9;
}

float flakes(vec2 p) {
  float sum = 0.;
  for (int i = 0; i < 3; i++) {
    float z = 9. + float(i) * 7.;
    vec2 q = p * z + vec2(sin(time * .3 + float(i)) * .6 + time * .16, time * (1.1 + float(i) * .25));
    vec2 id = floor(q);
    float h = hash(id + float(i) * 57.);
    if (h < .72) continue;
    vec2 off = fract(q) - .5 - (vec2(hash(id + 11.), hash(id + 29.)) - .5) * .62;
    sum += smoothstep(.085 - float(i) * .012, .0, length(off)) * (.55 - float(i) * .12);
  }
  return sum;
}

void main() {
  vec2 p = (gl_FragCoord.xy - .5 * size) / size.y;
  p.y -= horizon;
  p = focus + (p - anchor) / zoom;

  vec3 c;
  float far = drift(p.x, 0.), mid = drift(p.x, 1.), close = drift(p.x, 2.);
  if (p.y > far) {
    c = heaven(p);
    // The forest at the end of the field.
    float cell = p.x * 85.;
    float tall = (.35 + .65 * hash(vec2(cell, 3.))) * .03 * smoothstep(.42, .75, noise(vec2(p.x * 3.4 + 7., 3.)));
    float tree = tall * (1. - abs(fract(cell) - .5) * 2.) - (p.y - far);
    c = mix(c, vec3(.03, .055, .12) + tint * .012, smoothstep(0., .0025, tree));
  } else if (p.y > mid) c = snow(p, 0., far);
  else if (p.y > close) c = snow(p, 1., mid);
  else c = snow(p, 2., close);

  // She stands in the snow, dark, with the light on her edge.
  if (her.z > 0.) {
    vec2 q = vec2((p.x - her.x) / her.z + .5, (p.y - her.y) / her.z);
    if (q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1.) {
      vec2 uv = vec2((q.x + her.w) * .5, 1. - q.y);
      vec4 f = texture(figure, uv);
      vec2 toward = count > 0. ? normalize(place[0].xy - p + 1e-4) : vec2(0., 1.);
      float edge = f.a * (1. - texture(figure, uv + vec2(toward.x * .5, -toward.y) * .022).a);
      float sky = f.a * (1. - texture(figure, uv + vec2(.0, -.014)).a);
      vec3 light = count > 0. ? shine[0].rgb * place[0].z * min(1., .035 / (dot(place[0].xy - p, place[0].xy - p) + .02)) : vec3(0.);
      vec3 body = f.rgb * (vec3(.17, .23, .4) + light * .42);
      c = mix(c, body + edge * light * 1.1 + sky * vec3(.1, .24, .28) * (.4 + aurora), f.a);
    }
  }

  for (int i = 0; i < int(count); i++) {
    vec2 d = p - place[i].xy;
    float r = dot(d, d);
    float landed = step(.0001, shine[i].a);
    float glow = .00042 / (r + .00007) + .0026 / (r + .016);
    glow += .00006 / (abs(d.x) * 3. + .0016) * exp(-abs(d.y) * 34.) + .00004 / (abs(d.y) * 3. + .0016) * exp(-abs(d.x) * 40.);
    float behind = -dot(d, heading);
    float aside = abs(dot(d, vec2(-heading.y, heading.x)));
    float tail = place[i].w;
    if (tail > 0. && behind > 0.) {
      float s = clamp(behind / tail, 0., 1.);
      float w = .0078 * (1. - s) + .0008;
      glow += exp(-aside * aside / (w * w)) * (1. - s) * (1. - s) * 1.25 + exp(-aside / .02) * (1. - s) * .2;
    }
    // Snow thrown up, and what floats over the place afterwards.
    if (landed > 0. && d.y > -.06) {
      float a = shine[i].a;
      vec2 q = vec2(d.x * .8 + d.y * .6, d.y * .8 - d.x * .6);
      float cloud = noise(q * 30. + float(i) * 7. - vec2(0., a * 5.)) * (.45 + noise(q.yx * 74. + a * 7.)) * smoothstep(-.03, .02, d.y);
      float reach = .05 + a * .17;
      glow += cloud * exp(-(d.x * d.x) / (reach * reach) - max(d.y, 0.) / (reach * .8)) * (1. - a) * 1.7;
    }
    vec3 hot = mix(shine[i].rgb, vec3(1.), .62 * smoothstep(.6, 3., glow));
    c += hot * glow * place[i].z;
  }
  c += flakes(p + vec2(0., horizon)) * (vec3(.42, .5, .64) + tint * .3) * .62;

  c *= 1. - .3 * dot(p - vec2(0., .1 - horizon * .4), p - vec2(0., .1 - horizon * .4));
  c = mix(c, c * .16, dim);
  c = c / (1. + max(c - .72, 0.));                                      // bright light rolls off, it does not clip
  colour = vec4(c + (hash(gl_FragCoord.xy) - .5) / 220., 1.);
}`;

/** The box of the picture on the canvas. */
export const PICTURE_BOX = /* glsl */ `#version 300 es
in vec2 at;
uniform vec4 box; // left, bottom, width, height in clip space
out vec2 uv;
void main() {
  uv = at * .5 + .5;
  gl_Position = vec4(box.xy + uv * box.zw, 0., 1.);
}`;

export const PICTURE = /* glsl */ `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D picture, grain;
uniform vec2 pixels;               // the box in pixels
uniform vec4 part;                 // which part of the picture fills the box
uniform vec2 face;
uniform float lines, sweep, corner, time, shown;
uniform vec3 light;
out vec4 colour;

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return textureLod(grain, (i + f + .5) / 256., 0.).r;
}
float grey(vec2 at, float level) { return dot(textureLod(picture, at, level).rgb, vec3(.3, .59, .11)); }

void main() {
  vec2 at = part.xy + vec2(uv.x, 1. - uv.y) * part.zw;
  float level = log2(float(textureSize(picture, 0).x) * part.z / pixels.x);
  vec3 paint = texture(picture, at).rgb;

  // Where the picture is darker than around it she would draw a line: here a line of light.
  float near = grey(at, max(0., level)), wide = grey(at, max(0., level) + 3.2);
  float line = smoothstep(.05, .34, (wide - near) / (wide + .16));
  float fine = smoothstep(.03, .3, abs(near - grey(at + vec2(.0022, .0016), max(0., level))) / (near + .2));
  float from = length((at - face) * vec2(1., 1.25)) + (noise(at * vec2(11., 15.)) - .5) * .2 + (noise(at * vec2(150., 210.)) - .5) * .07;
  float drawn = smoothstep(0., .3, lines * 1.75 - from);
  float tip = smoothstep(.16, .0, abs(lines * 1.75 - from - .1)) * (1. - smoothstep(.85, 1., lines));
  vec3 dark = light * (line * .95 + fine * .3) * drawn * (1. + tip * 2.2) + light * (.02 + wide * .035) * drawn;
  dark += vec3(.008, .012, .03);

  // Then the colours come across, behind an edge of light.
  // The edge has bristles, like a wide brush going over it.
  vec2 brush = vec2(uv.x * pixels.x / pixels.y, 1. - uv.y) * mat2(.78, .63, -.63, .78);
  float bristle = (noise(vec2(brush.x * 5., brush.y * 95.)) - .5) * .06 + (noise(vec2(brush.x * 9. + 5., brush.y * 230.)) - .5) * .03;
  float across = uv.x * .62 + (1. - uv.y) * .5 + (noise(uv * vec2(7., 9.) + 9.) - .5) * .06 + bristle;
  float edge = sweep * 1.36 - .12 - across;
  float open = smoothstep(-.02, .1, edge);
  vec3 c = mix(dark, paint, open);
  c += light * (exp(-edge * edge * 420.) * .8 + exp(-max(edge, 0.) * 8.) * .25 * smoothstep(-.05, .03, edge)) * (1. - smoothstep(.93, 1., sweep));

  vec2 half_ = pixels * .5, q = abs(uv * pixels - half_) - half_ + corner;
  float inside = 1. - smoothstep(-.7, .7, length(max(q, 0.)) + min(max(q.x, q.y), 0.) - corner);
  colour = vec4(c * inside * shown, inside * shown);
}`;
