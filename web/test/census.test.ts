import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blockReason, filenameWarning, parseCensus, summarise } from '../src/census';

const dir = '/mnt/user-data/uploads';
const files = readdirSync(dir).filter((f) => /Census.*\.html$/.test(f));

describe('census parser on real files', () => {
  it('finds files', () => expect(files.length).toBeGreaterThan(0));
  for (const f of files) {
    it(`parses ${f}`, () => {
      const p = parseCensus(readFileSync(`${dir}/${f}`, 'utf8'));
      const claimed = f.match(/(\d{8})\.html$/)![1];
      console.log(f.slice(9), p.emis, p.basic.name, p.basic.markaz, JSON.stringify(summarise(p)), p.warnings);
      expect(p.emis).toMatch(/^\d{8}$/);
      expect(p.basic.name).toBeTruthy();
      expect(p.enrolment.length).toBeGreaterThan(5);
      const fw = filenameWarning(f, p);
      if (claimed !== p.emis) { expect(fw).toContain(p.emis); expect(p.warnings.length).toBeGreaterThan(0); expect(blockReason(p)).toMatch(/incomplete/); return; }
      expect(blockReason(p)).toBeNull();
      expect(fw).toBeNull();
      expect(p.warnings).toEqual([]);
      expect(p.teachers.length).toBeGreaterThan(0);
      // never keep identity numbers
      expect(JSON.stringify(p)).not.toMatch(/\d{5}-\d{7}-\d/);
      void claimed;
    });
  }
  it('tolerates garbage', () => {
    const p = parseCensus('<html><body>nothing</body></html>');
    expect(p.warnings.length).toBeGreaterThan(0);
  });
});
