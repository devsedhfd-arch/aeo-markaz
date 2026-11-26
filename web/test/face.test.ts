import { describe, expect, it } from 'vitest';
import { distance, enrolProblem, identify, liveConfirmed, Template } from '../src/face/engine';

const v = (x: number, n = 128) => Array(n).fill(x);
const T = (id: string, base: number): Template => ({ staffId: id, name: id, vecs: [v(base), v(base + 0.01)] });
describe('face matching', () => {
  it('distance is euclidean', () => { expect(distance([0, 0], [3, 4])).toBe(5); });
  it('finds the closest enrolled face', () => {
    const r = identify(v(0.31), [T('a', 0.1), T('b', 0.3), T('c', 0.6)]);
    expect(r.staffId).toBe('b');
  });
  it('says nobody when no face is close enough', () => {
    expect(identify(v(2), [T('a', 0.1), T('b', 0.3)]).staffId).toBeNull();
    expect(identify(v(0.1), []).staffId).toBeNull();
  });
  it('refuses to guess between two people who look alike', () => {
    const r = identify(v(0.2), [{ staffId: 'a', name: 'a', vecs: [v(0.2)] }, { staffId: 'b', name: 'b', vecs: [v(0.2005)] }]);
    expect(r.staffId).toBeNull();
  });
  it('a single enrolled teacher is matched without a runner-up', () => {
    expect(identify(v(0.1), [T('a', 0.1)]).staffId).toBe('a');
  });
});
describe('enrolment quality', () => {
  const f = (o: object = {}) => ({ score: 0.95, width: 200, frameWidth: 640, yaw: 0.5, descriptor: [], ...o });
  it('accepts one clear, front-facing face', () => { expect(enrolProblem([f()])).toBeNull(); });
  it('rejects empty, crowded, small, turned and unclear pictures', () => {
    expect(enrolProblem([])).toBe('qNoFace');
    expect(enrolProblem([f(), f()])).toBe('qMany');
    expect(enrolProblem([f({ width: 60 })])).toBe('qSmall');
    expect(enrolProblem([f({ yaw: 0.9 })])).toBe('qTurn');
    expect(enrolProblem([f({ score: 0.55 })])).toBe('qLow');
  });
});
describe('live check', () => {
  const fr = (id: string | null, yaw: number) => ({ staffId: id, yaw });
  it('needs the same person several times and a head movement', () => {
    expect(liveConfirmed([fr('a', 0.5), fr('a', 0.5), fr('a', 0.5)])).toMatchObject({ staffId: 'a', recognised: true, moved: false });
    expect(liveConfirmed([fr('a', 0.42), fr('a', 0.5), fr('a', 0.58)])).toMatchObject({ staffId: 'a', recognised: true, moved: true });
    expect(liveConfirmed([fr('a', 0.4), fr('a', 0.6)])).toMatchObject({ recognised: false });
    expect(liveConfirmed([fr(null, 0.4), fr(null, 0.6)])).toMatchObject({ staffId: null });
  });
  it('frames of two different people are not mixed together', () => {
    expect(liveConfirmed([fr('a', 0.4), fr('b', 0.5), fr('a', 0.6), fr('b', 0.45)]).recognised).toBe(false);
  });
});
