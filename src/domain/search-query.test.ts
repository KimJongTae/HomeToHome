import { describe, expect, it } from 'vitest';
import { parseSearchQuery } from './search-query';

describe('parseSearchQuery', () => {
  it('drops dates and reports STAY_TOO_SHORT', () => {
    const r = parseSearchQuery({ checkIn: '2027-03-15', checkOut: '2027-04-14' });
    expect(r.query.checkIn).toBeUndefined();
    expect(r.query.checkOut).toBeUndefined();
    expect(r.issues).toEqual(['STAY_TOO_SHORT']);
  });
  it('reports STAY_TOO_LONG', () => {
    const r = parseSearchQuery({ checkIn: '2027-03-15', checkOut: '2027-09-16' });
    expect(r.issues).toEqual(['STAY_TOO_LONG']);
    expect(r.query.checkIn).toBeUndefined();
  });
  it('reports INVALID_RANGE for checkOut <= checkIn', () => {
    const r = parseSearchQuery({ checkIn: '2027-05-01', checkOut: '2027-04-01' });
    expect(r.issues).toEqual(['INVALID_RANGE']);
    expect(r.query.checkOut).toBeUndefined();
  });
  it('reports INVALID_RANGE when only one date is given', () => {
    const r = parseSearchQuery({ checkIn: '2027-05-01' });
    expect(r.issues).toEqual(['INVALID_RANGE']);
    expect(r.query.checkIn).toBeUndefined();
  });
  it('reports INVALID_DATE for nonexistent dates and drops both', () => {
    const r = parseSearchQuery({ checkIn: '2027-02-30', checkOut: '2027-05-01' });
    expect(r.issues).toEqual(['INVALID_DATE']);
    expect(r.query.checkIn).toBeUndefined();
    expect(r.query.checkOut).toBeUndefined();
  });
  it('keeps a valid date pair', () => {
    const r = parseSearchQuery({ checkIn: '2027-03-15', checkOut: '2027-05-24' });
    expect(r.issues).toEqual([]);
    expect(r.query).toMatchObject({ checkIn: '2027-03-15', checkOut: '2027-05-24', page: 1 });
  });
  it('reports UNKNOWN_DISTRICT and drops it', () => {
    const r = parseSearchQuery({ district: 'Busan' });
    expect(r.issues).toEqual(['UNKNOWN_DISTRICT']);
    expect(r.query.district).toBeUndefined();
    expect(parseSearchQuery({ district: 'Mapo-gu' }).query.district).toBe('Mapo-gu');
  });
  it('page defaults to 1 and falls back for invalid values', () => {
    expect(parseSearchQuery({}).query.page).toBe(1);
    expect(parseSearchQuery({ page: '-2' }).query.page).toBe(1);
    expect(parseSearchQuery({ page: '0' }).query.page).toBe(1);
    expect(parseSearchQuery({ page: 'x' }).query.page).toBe(1);
    expect(parseSearchQuery({ page: '3' }).query.page).toBe(3);
  });
  it('keeps gender female/male, drops others silently', () => {
    expect(parseSearchQuery({ gender: 'female' }).query.gender).toBe('female');
    expect(parseSearchQuery({ gender: 'male' }).query.gender).toBe('male');
    const r = parseSearchQuery({ gender: 'other' });
    expect(r.query.gender).toBeUndefined();
    expect(r.issues).toEqual([]);
  });
  it('validates occupants 1-10', () => {
    expect(parseSearchQuery({ occupants: '2' }).query.occupants).toBe(2);
    expect(parseSearchQuery({ occupants: '0' }).query.occupants).toBeUndefined();
    expect(parseSearchQuery({ occupants: '11' }).query.occupants).toBeUndefined();
    expect(parseSearchQuery({ occupants: '1.5' }).query.occupants).toBeUndefined();
  });
  it('validates roomType and rents silently', () => {
    expect(parseSearchQuery({ roomType: 'STUDIO' }).query.roomType).toBe('STUDIO');
    expect(parseSearchQuery({ roomType: 'castle' }).query.roomType).toBeUndefined();
    const ok = parseSearchQuery({ minRent: '500000', maxRent: '900000' });
    expect(ok.query).toMatchObject({ minRent: 500000, maxRent: 900000 });
    expect(parseSearchQuery({ minRent: '-1' }).query.minRent).toBeUndefined();
    expect(parseSearchQuery({ maxRent: 'abc' }).query.maxRent).toBeUndefined();
    expect(parseSearchQuery({ minRent: '1.5' }).query.minRent).toBeUndefined();
    const inverted = parseSearchQuery({ minRent: '900', maxRent: '100' });
    expect(inverted.query.minRent).toBeUndefined();
    expect(inverted.query.maxRent).toBeUndefined();
    expect(inverted.issues).toEqual([]);
  });
  it('drops out-of-range rents silently', () => {
    const r = parseSearchQuery({ maxRent: '10000000000', minRent: '99999999999' });
    expect(r.query.maxRent).toBeUndefined();
    expect(r.query.minRent).toBeUndefined();
    expect(r.issues).toEqual([]);
    expect(parseSearchQuery({ maxRent: '100000000' }).query.maxRent).toBe(100000000);
  });
  it('caps page at 1000', () => {
    expect(parseSearchQuery({ page: '5000' }).query.page).toBe(1000);
    expect(parseSearchQuery({ page: '1000' }).query.page).toBe(1000);
  });
  it('takes the first value of array params', () => {
    const r = parseSearchQuery({ district: ['Mapo-gu', 'Busan'], page: ['2', '3'] });
    expect(r.query.district).toBe('Mapo-gu');
    expect(r.query.page).toBe(2);
  });
});
