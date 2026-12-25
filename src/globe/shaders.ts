/** GLSL twin of project()/normalAt() in math.ts. Keep the two in step. */
const UNROLL = /* glsl */ `
uniform float uK;
uniform vec2 uCenter; // radians: lon, lat of the point facing the camera

vec3 unroll(float dlon, float lat, float h, out vec3 nrm) {
  float a = dlon * uK;
  float b = lat * uK;
  float cl = cos(b);
  vec3 n = vec3(sin(a) * cl, sin(b), cos(a) * cl);
  vec3 p = vec3(n.x / uK + n.x * h, n.y / uK + n.y * h, (n.z - 1.0) / uK + 1.0 + n.z * h);
  float phi = uCenter.y * uK;
  float c = cos(phi);
  float s = sin(phi);
  p.y -= s / uK;
  p.z -= (c - 1.0) / uK + 1.0;
  nrm = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
  return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c + 1.0);
}

float wrapPi(float a) {
  return mod(a + 3.14159265, 6.2831853) - 3.14159265;
}
`;

const ID_LOOKUP = /* glsl */ `
int idAt(sampler2D map, vec2 uv) {
  ivec2 size = textureSize(map, 0);
  ivec2 p = ivec2(int(fract(uv.x) * float(size.x)), clamp(int(uv.y * float(size.y)), 0, size.y - 1));
  vec2 rg = texelFetch(map, p, 0).rg * 255.0;
  return int(rg.r + 0.5) + int(rg.g + 0.5) * 256;
}
`;

export const earthVertex = /* glsl */ `
${UNROLL}
${ID_LOOKUP}
uniform sampler2D uIdMap;
uniform sampler2D uPalette;
uniform float uLens;
uniform float uExtrude;
out vec2 vGeo;
out vec3 vPos;
out vec3 vNrm;

void main() {
  float lon = position.x + uCenter.x;
  float lat = position.y;
  float h = 0.0;
  if (uLens > 0.001) {
    int id = idAt(uIdMap, vec2(lon / 6.2831853 + 0.5, lat / 3.14159265 + 0.5));
    if (id > 0) h = texelFetch(uPalette, ivec2(id, 0), 0).a * uExtrude * uLens;
  }
  vec3 nrm;
  vec3 p = unroll(position.x, lat, h, nrm);
  vGeo = vec2(lon, lat);
  vPos = p;
  vNrm = nrm;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const earthFragment = /* glsl */ `
precision highp float;
precision highp int;
${ID_LOOKUP}
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uWater;
uniform sampler2D uTopo;
uniform sampler2D uIdMap;
uniform sampler2D uPalette;
uniform sampler2D uRegionMap;
uniform vec4 uRegionBox; // west, south, spanLon, spanLat (degrees)
uniform float uRegionMix;
uniform int uRegionHover;
uniform int uRegionSelected;
uniform int uHover;
uniform int uSelected;
uniform float uHoverMix;
uniform float uFocus;
uniform sampler2D uFocusMap; // the selected country alone, at high resolution
uniform vec4 uFocusBox;
uniform float uLens;
uniform float uAtlas;
uniform vec3 uSun;     // geographic frame
uniform vec3 uSunView; // view frame
uniform vec3 uAccent;
in vec2 vGeo;
in vec3 vPos;
in vec3 vNrm;
out vec4 outColor;

const float PI = 3.14159265;

vec3 tone(int i) {
  int k = int(mod(float(i) * 7.0 + 3.0, 8.0));
  if (k == 0) return vec3(0.91, 0.55, 0.30);
  if (k == 1) return vec3(0.35, 0.66, 0.52);
  if (k == 2) return vec3(0.89, 0.73, 0.32);
  if (k == 3) return vec3(0.81, 0.42, 0.45);
  if (k == 4) return vec3(0.44, 0.58, 0.80);
  if (k == 5) return vec3(0.62, 0.71, 0.36);
  if (k == 6) return vec3(0.66, 0.50, 0.74);
  return vec3(0.34, 0.68, 0.72);
}

void main() {
  vec2 uv = vec2(vGeo.x / (2.0 * PI) + 0.5, vGeo.y / PI + 0.5);
  int cid = idAt(uIdMap, uv);
  vec3 day = texture(uDay, uv).rgb;
  vec3 night = texture(uNight, uv).rgb;
  float water = texture(uWater, uv).r;

  vec3 n = vec3(cos(vGeo.y) * cos(vGeo.x), sin(vGeo.y), cos(vGeo.y) * sin(vGeo.x));
  float sd = dot(n, uSun);
  float dayAmount = smoothstep(-0.14, 0.2, sd);

  float lumaDay = dot(day, vec3(0.299, 0.587, 0.114));
  vec3 lit = mix(vec3(lumaDay), day, 1.18) * (0.62 + 0.62 * pow(max(sd, 0.0), 0.6));
  // City lights are the only warm pixels in the night map, so pull them out by redness.
  // A second, blurrier sample gives each city a halo.
  vec3 halo = texture(uNight, uv, 2.5).rgb;
  vec3 sharp = texture(uNight, uv, -0.8).rgb;
  float core = pow(smoothstep(0.0, 0.2, sharp.r - sharp.b * 0.6), 0.72);
  float bloom = pow(smoothstep(0.0, 0.09, halo.r - halo.b * 0.6), 0.8);
  vec3 lights = vec3(1.0, 0.75, 0.4) * (core * 1.5 + bloom * 0.62) + vec3(0.3, 0.27, 0.22) * core * core;
  vec3 dark = day * vec3(0.13, 0.19, 0.34) + lights + vec3(0.006, 0.012, 0.03);
  vec3 color = mix(dark, lit, dayAmount);
  color += vec3(1.0, 0.42, 0.18) * exp(-pow(sd * 12.0, 2.0)) * 0.05;

  vec3 V = normalize(cameraPosition - vPos);
  float glint = pow(max(dot(reflect(-uSunView, vNrm), V), 0.0), 48.0);
  color += vec3(1.0, 0.86, 0.62) * glint * water * 0.34 * dayAmount;

  if (uAtlas > 0.001) {
    float e = 1.0 / 2048.0;
    float relief = texture(uTopo, uv + vec2(-e, e)).r - texture(uTopo, uv + vec2(e, -e)).r;
    vec3 sea = mix(vec3(0.055, 0.17, 0.30), vec3(0.09, 0.27, 0.42), smoothstep(0.0, 0.6, lumaDay));
    vec3 land = cid > 0 ? tone(cid) : vec3(0.78, 0.80, 0.82);
    land *= 0.98 + relief * 1.7;
    vec3 atlas = mix(land, sea, cid > 0 ? 0.0 : water);
    atlas *= mix(0.52, 1.0, dayAmount);
    atlas += lights * (1.0 - dayAmount) * 0.45;
    color = mix(color, atlas, uAtlas);
  }

  vec2 d = fwidth(uv) * 0.9;

  if (uLens > 0.001) {
    vec3 base = cid > 0 ? texelFetch(uPalette, ivec2(cid, 0), 0).rgb : vec3(0.035, 0.085, 0.15);
    vec3 face = normalize(cross(dFdx(vPos), dFdy(vPos)));
    float lambert = max(dot(face, normalize(vec3(-0.45, 0.6, 0.66))), 0.0);
    vec3 lensColor = base * (0.42 + 0.68 * lambert);
    if (idAt(uIdMap, uv + vec2(d.x, 0.0)) != cid || idAt(uIdMap, uv + vec2(0.0, d.y)) != cid) lensColor *= 0.6;
    color = mix(color, lensColor, uLens);
  }

  if (uFocus > 0.001) {
    // The world id map is too coarse to edge a country seen up close.
    vec2 f = vec2(mod(degrees(vGeo.x) - uFocusBox.x, 360.0) / uFocusBox.z, (degrees(vGeo.y) - uFocusBox.y) / uFocusBox.w);
    bool inside = f.x >= 0.0 && f.x < 0.9995 && f.y >= 0.0 && f.y <= 1.0 && idAt(uFocusMap, f) > 0;
    color = mix(color, inside ? color * 1.12 + uAccent * 0.08 : color * vec3(0.36, 0.40, 0.50), uFocus);
  }
  if (cid > 0 && cid == uHover) color = mix(color, color * 1.2 + uAccent * 0.17, uHoverMix);

  if (uRegionMix > 0.001) {
    float lonDeg = degrees(vGeo.x);
    vec2 r = vec2(mod(lonDeg - uRegionBox.x, 360.0) / uRegionBox.z, (degrees(vGeo.y) - uRegionBox.y) / uRegionBox.w);
    if (r.x >= 0.0 && r.x <= 1.0 && r.y >= 0.0 && r.y <= 1.0) {
      int rid = idAt(uRegionMap, r);
      // Clamp the lookup so the wrap in fract() cannot bleed the far edge back in.
      if (rid > 0 && r.x < 0.9995) {
        float shade = 0.82 + 0.36 * lumaDay;
        float amount = rid == uRegionSelected ? 0.86 : (rid == uRegionHover ? 0.74 : 0.46);
        vec3 fill = tone(rid) * shade * mix(0.66, 1.0, dayAmount);
        if (rid == uRegionHover) fill *= 1.14;
        if (rid == uRegionSelected) {
          fill = vec3(1.0, 0.74, 0.30) * shade * mix(0.8, 1.0, dayAmount);
          amount = 0.68;
        }
        if (uRegionSelected > 0 && rid != uRegionSelected) amount *= 0.55;
        color = mix(color, fill, amount * uRegionMix);
      }
    }
  }

  outColor = vec4(color, 1.0);
}
`;

export const cloudVertex = /* glsl */ `
${UNROLL}
out vec2 vGeo;
void main() {
  vec3 nrm;
  vec3 p = unroll(position.x, position.y, 0.006, nrm);
  vGeo = vec2(position.x + uCenter.x, position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const cloudFragment = /* glsl */ `
precision highp float;
uniform sampler2D uClouds;
uniform vec3 uSun;
uniform float uOpacity;
uniform float uDrift;
in vec2 vGeo;
out vec4 outColor;
void main() {
  vec2 uv = vec2(vGeo.x / 6.2831853 + 0.5 + uDrift, vGeo.y / 3.14159265 + 0.5);
  vec4 c = texture(uClouds, uv);
  vec3 n = vec3(cos(vGeo.y) * cos(vGeo.x), sin(vGeo.y), cos(vGeo.y) * sin(vGeo.x));
  float light = smoothstep(-0.2, 0.35, dot(n, uSun));
  float alpha = c.r * uOpacity * mix(0.16, 1.0, light);
  outColor = vec4(mix(vec3(0.20, 0.27, 0.42), vec3(1.0), light), alpha);
}
`;

export const lineVertex = /* glsl */ `
${UNROLL}
in vec4 aSeg; // lonA, latA, lonB, latB in degrees
uniform float uWidth;
uniform float uHeight;
uniform vec2 uResolution;
out float vSide;

void main() {
  float a = wrapPi(radians(aSeg.x) - uCenter.x);
  float b = wrapPi(radians(aSeg.z) - uCenter.x);
  if (abs(a - b) > 3.14159265) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 n;
  vec4 ca = projectionMatrix * viewMatrix * vec4(unroll(a, radians(aSeg.y), uHeight, n), 1.0);
  vec4 cb = projectionMatrix * viewMatrix * vec4(unroll(b, radians(aSeg.w), uHeight, n), 1.0);
  vec2 sa = ca.xy / ca.w * uResolution;
  vec2 sb = cb.xy / cb.w * uResolution;
  vec2 dir = normalize(sb - sa + vec2(1e-5, 0.0));
  vec2 nrm = vec2(-dir.y, dir.x);
  vec4 clip = position.x < 0.5 ? ca : cb;
  float cap = position.x < 0.5 ? -0.5 : 0.5;
  clip.xy += (nrm * position.y * uWidth + dir * cap * uWidth) / uResolution * clip.w;
  vSide = position.y;
  gl_Position = clip;
}
`;

export const lineFragment = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
in float vSide;
out vec4 outColor;
void main() {
  float alpha = (1.0 - smoothstep(0.4, 1.0, abs(vSide))) * uOpacity;
  if (alpha < 0.004) discard;
  outColor = vec4(uColor, alpha);
}
`;

export const atmosphereVertex = /* glsl */ `
out vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const atmosphereFragment = /* glsl */ `
precision highp float;
uniform vec3 uSunView;
uniform float uOpacity;
in vec3 vWorld;
out vec4 outColor;
void main() {
  vec3 ray = normalize(vWorld - cameraPosition);
  float along = -dot(cameraPosition, ray);
  vec3 closest = cameraPosition + ray * along;
  float r = length(closest);
  float outer = exp(-max(r - 1.0, 0.0) * 26.0) * step(1.0, r);
  float inner = pow(clamp(r, 0.0, 1.0), 9.0) * step(r, 1.0);
  float sun = smoothstep(-0.5, 0.7, dot(normalize(closest), uSunView));
  vec3 color = mix(vec3(0.10, 0.20, 0.55), vec3(0.42, 0.70, 1.0), sun);
  float alpha = (outer * 0.95 + inner * 0.62) * mix(0.22, 1.0, sun) * uOpacity;
  outColor = vec4(color, alpha);
}
`;

export const starVertex = /* glsl */ `
in float aSize;
uniform float uDpr;
void main() {
  gl_PointSize = aSize * uDpr;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

export const starFragment = /* glsl */ `
precision highp float;
uniform float uOpacity;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float alpha = smoothstep(0.5, 0.1, d) * 0.78 * uOpacity;
  outColor = vec4(0.82, 0.88, 1.0, alpha);
}
`;
