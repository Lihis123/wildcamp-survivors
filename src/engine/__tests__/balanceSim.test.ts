import { describe, expect, it } from 'vitest';
import { formatBalanceReport, runBalanceBatch, runHeadlessRun } from '../balanceSim';

describe('headless balance harness', () => {
  it('runs deterministically for identical seeds and tracks damage by species and element', () => {
    const a = runHeadlessRun(2026, { maxNights: 3 });
    const b = runHeadlessRun(2026, { maxNights: 3 });

    expect(a).toEqual(b);
    expect(a.enemiesDefeated).toBeGreaterThan(0);
    expect(Object.keys(a.damageBySpecies).length).toBeGreaterThan(0);
    expect(Object.keys(a.damageByElement).length).toBeGreaterThan(0);
  }, 15000);

  it('produces a valid batch report and formatted summary', () => {
    const report = runBalanceBatch({ seeds: 3, startSeed: 500, maxNights: 3 });
    expect(report.seedsRun).toBe(3);
    expect(report.speciesRows.length).toBeGreaterThan(0);
    expect(report.elementRows.length).toBeGreaterThan(0);

    const text = formatBalanceReport(report);
    expect(text).toContain('Balance Report');
    expect(text).toContain('Species Performance:');
    expect(text).toContain('Element Damage Share:');
  }, 15000);
});
