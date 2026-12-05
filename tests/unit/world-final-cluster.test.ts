import { describe, expect, it } from 'vitest';
import { worldFinalScattered } from '../../src/lib/engine/areas';

describe('ENG-WFC World final round is one confusable cluster (Ahmad 2026-12-05)', () => {
  it('ENG-WFC-01 Bangladesh left with European countries is refused', () => {
    expect(worldFinalScattered(['ALB', 'BGD', 'BIH', 'BLR', 'MNE', 'SRB', 'TUR', 'UKR'], 'BGD')).toBe(true);
  });
  it('ENG-WFC-02 a country from another zone among the decoys is refused, even when the hidden one fits', () => {
    expect(worldFinalScattered(['ALB', 'BIH', 'MNE', 'SRB', 'MKD', 'BRA'], 'MKD')).toBe(true);
  });
  it('ENG-WFC-03 a lone country of its area is refused', () => {
    expect(worldFinalScattered(['BEN', 'GAB', 'GNQ', 'LBR', 'TGO', 'UGA'], 'LBR')).toBe(true);
  });
  it('ENG-WFC-04 a clustered pool passes', () => {
    expect(worldFinalScattered(['BDI', 'DJI', 'MDG', 'RWA', 'SOM'], 'DJI')).toBe(false);
    expect(worldFinalScattered(['ALB', 'BIH', 'MNE', 'SRB', 'MKD', 'MDA', 'UKR', 'BLR'], 'MKD')).toBe(false);
  });
});
