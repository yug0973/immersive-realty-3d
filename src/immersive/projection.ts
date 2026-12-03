import * as THREE from 'three';
import { EYE_HEIGHT, Point } from './tourData';

/** Depth maps are (COLUMNS + 1) x (ROWS + 1) unsigned 16-bit radial distances in centimetres. */
export const DEPTH_COLUMNS = 360;
export const DEPTH_ROWS = 180;

/** Model metres (x east, y north, z up) to three.js world space (y up). */
export const toWorld = ([x, y]: Point, height = EYE_HEIGHT): THREE.Vector3 =>
  new THREE.Vector3(x, height, -y);

/** Heading in radians, clockwise from north (-Z), of the direction between two model points. */
export const headingBetween = (from: Point, to: Point): number =>
  Math.atan2(to[0] - from[0], to[1] - from[1]);

/** Shortest signed difference between two angles. */
export const angleDelta = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

export const directionFromAngles = (longitude: number, latitude: number, target = new THREE.Vector3()) =>
  target.set(
    Math.sin(longitude) * Math.cos(latitude),
    Math.sin(latitude),
    -Math.cos(longitude) * Math.cos(latitude),
  );

/** Distance in metres from a panorama's origin to the surface seen along a world-space direction. */
export const sampleDepth = (depth: Uint16Array, direction: THREE.Vector3): number => {
  const length = direction.length() || 1;
  const longitude = Math.atan2(direction.x, -direction.z);
  const latitude = Math.asin(THREE.MathUtils.clamp(direction.y / length, -1, 1));
  const column = Math.round((longitude / (Math.PI * 2) + 0.5) * DEPTH_COLUMNS);
  const row = Math.round((0.5 - latitude / Math.PI) * DEPTH_ROWS);
  return depth[row * (DEPTH_COLUMNS + 1) + column] / 100;
};

/**
 * Rebuilds the room around a panorama: a sphere whose vertices sit at the true surface distance,
 * so that moving the camera produces real parallax.
 */
export const buildDepthGeometry = (depth: Uint16Array, origin: THREE.Vector3): THREE.BufferGeometry => {
  const stride = DEPTH_COLUMNS + 1;
  const expected = stride * (DEPTH_ROWS + 1);
  if (depth.length !== expected) {
    throw new Error(`Depth map has ${depth.length} samples, expected ${expected}`);
  }

  const positions = new Float32Array(expected * 3);
  const direction = new THREE.Vector3();
  for (let row = 0; row <= DEPTH_ROWS; row += 1) {
    const latitude = (0.5 - row / DEPTH_ROWS) * Math.PI;
    for (let column = 0; column <= DEPTH_COLUMNS; column += 1) {
      const longitude = (column / DEPTH_COLUMNS - 0.5) * Math.PI * 2;
      const index = row * stride + column;
      const distance = Math.max(depth[index] / 100, 0.25);
      directionFromAngles(longitude, latitude, direction).multiplyScalar(distance).add(origin);
      positions.set([direction.x, direction.y, direction.z], index * 3);
    }
  }

  const indices = new Uint32Array(DEPTH_COLUMNS * DEPTH_ROWS * 6);
  let cursor = 0;
  for (let row = 0; row < DEPTH_ROWS; row += 1) {
    for (let column = 0; column < DEPTH_COLUMNS; column += 1) {
      const a = row * stride + column;
      const b = a + stride;
      indices.set([a, b, a + 1, b, b + 1, a + 1], cursor);
      cursor += 6;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
};
