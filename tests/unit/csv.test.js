import { describe, it, expect } from 'vitest';
import {
  parseCSV, toCSV, rowsToObjects, leadsToCSV, listingsToCSV, csvToLeadInputs, csvToListingInputs,
  LEAD_CSV_COLUMNS, LISTING_CSV_COLUMNS,
} from '../../app/js/core/csv.js';
import { createLead, createListing } from '../../app/js/core/models.js';
import { NOW } from './helpers.js';

describe('parseCSV', () => {
  it('simple rows and trailing newline ignored', () => {
    expect(parseCSV('a,b\n1,2\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCSV('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('quoted comma', () => {
    expect(parseCSV('name,addr\nAlice,"1 Orchard Rd, #01-01"')).toEqual([['name', 'addr'], ['Alice', '1 Orchard Rd, #01-01']]);
  });
  it('escaped quotes', () => {
    expect(parseCSV('"He said ""hi"""\n')).toEqual([['He said "hi"']]);
    expect(parseCSV('""""')).toEqual([['"']]);
  });
  it('newline in a quoted field (LF and CRLF)', () => {
    expect(parseCSV('a,"line1\nline2",c\nx,y,z')).toEqual([['a', 'line1\nline2', 'c'], ['x', 'y', 'z']]);
    expect(parseCSV('a,"l1\r\nl2"\r\n')).toEqual([['a', 'l1\r\nl2']]);
  });
  it('CRLF, LF and CR line endings', () => {
    expect(parseCSV('a,b\r\n1,2\r\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCSV('a,b\r1,2\r')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCSV('a\r\nb\nc\rd')).toEqual([['a'], ['b'], ['c'], ['d']]);
  });
  it('strips BOM', () => {
    expect(parseCSV('﻿name,phone\nA,1')).toEqual([['name', 'phone'], ['A', '1']]);
  });
  it('empty fields', () => {
    expect(parseCSV('a,,c\n,,\n"",x,')).toEqual([['a', '', 'c'], ['', '', ''], ['', 'x', '']]);
  });
  it('empty input', () => {
    expect(parseCSV('')).toEqual([]);
  });
  it('preserves leading/trailing spaces in fields', () => {
    expect(parseCSV(' a , b ')).toEqual([[' a ', ' b ']]);
  });
});

describe('toCSV', () => {
  it('quoting rules and CRLF', () => {
    expect(toCSV([['a', 'b,c', 'say "hi"', 'x\ny', ' pad', 'pad ', 'cr\r']])).toBe('a,"b,c","say ""hi""","x\ny"," pad","pad ","cr\r"');
    expect(toCSV([['a', 'b'], ['c', 'd']])).toBe('a,b\r\nc,d');
  });
  it('null/undefined -> empty; numbers and booleans stringified', () => {
    expect(toCSV([[null, undefined, 0, 12.5, true]])).toBe(',,0,12.5,true');
  });
  it('formula injection: prefixes \' to cells starting with = or @', () => {
    expect(toCSV([['=HYPERLINK("http://evil")', '@SUM(A1)', 'a=b', 'ok']])).toBe('"\'=HYPERLINK(""http://evil"")",\'@SUM(A1),a=b,ok');
    expect(parseCSV(toCSV([['=1+1']]))).toEqual([["'=1+1"]]);
  });
  it('round trip parseCSV(toCSV(rows)) deep-equals the rows', () => {
    const rows = [
      ['name', 'notes', 'empty', 'quote'],
      ['Alice, Tan', 'line1\nline2', '', '"quoted"'],
      ['  spaced  ', 'crlf\r\ninside', 'ünïcødé 👋', '-5'],
      ['plain', '+65 9123 4567', ',', '""'],
    ];
    expect(parseCSV(toCSV(rows))).toEqual(rows);
  });
});

describe('rowsToObjects', () => {
  it('trims headers and maps case-insensitively', () => {
    const { headers, objects } = rowsToObjects([[' Name ', 'PHONE', 'BudgetMax', 'Mystery'], ['A', '9', '1', 'm'], ['', '', '', '']]);
    expect(headers).toEqual(['name', 'phone', 'budgetMax', 'Mystery']);
    expect(objects).toEqual([{ name: 'A', phone: '9', budgetMax: '1', Mystery: 'm' }]);
  });
  it('empty', () => {
    expect(rowsToObjects([])).toEqual({ headers: [], objects: [] });
  });
});

describe('leadsToCSV / listingsToCSV', () => {
  it('leadsToCSV header row, propertyTypes joined with ;, consent yes/no', () => {
    const lead = createLead({ name: 'Alice Tan', phone: '91234567', propertyTypes: ['Condo', 'HDB'], consentGiven: true, consentDate: '2026-12-01', consentMethod: 'Verbal', remarks: 'Likes "sea" view, high floor' }, NOW);
    const csv = leadsToCSV([lead]);
    const rows = parseCSV(csv);
    expect(rows[0]).toEqual(LEAD_CSV_COLUMNS);
    const o = Object.fromEntries(LEAD_CSV_COLUMNS.map((c, i) => [c, rows[1][i]]));
    expect(o.propertyTypes).toBe('Condo;HDB');
    expect(o.consentGiven).toBe('yes');
    expect(o.remarks).toBe('Likes "sea" view, high floor');
    expect(o.budgetMax).toBe('');
    expect(o.createdAt).toBe(NOW.toISOString());
    expect(parseCSV(leadsToCSV([]))).toEqual([LEAD_CSV_COLUMNS]);
  });

  it('listingsToCSV header row', () => {
    const l = createListing({ address: '1 Orchard Rd', listingType: 'Sale', price: 1000000, bedrooms: 3 }, NOW);
    const rows = parseCSV(listingsToCSV([l]));
    expect(rows[0]).toEqual(LISTING_CSV_COLUMNS);
    expect(rows[1][LISTING_CSV_COLUMNS.indexOf('price')]).toBe('1000000');
  });

  it('a malicious name is neutralised on export', () => {
    const lead = createLead({ name: '=cmd|"/c calc"!A1' }, NOW);
    const rows = parseCSV(leadsToCSV([lead]));
    expect(rows[1][0].startsWith("'=")).toBe(true);
  });
});

describe('csvToLeadInputs', () => {
  it('enum case-insensitivity, propertyTypes Condo;HDB, booleans, money', () => {
    const text = 'Name,Phone,Email,Source,Intent,BudgetMax,PropertyTypes,Temperature,Stage,ConsentGiven,ConsentDate,ConsentMethod,Extra\n' +
      'Alice,91234567,a@x.com,propertyguru,rent,S$4.5k,condo;hdb,hot,contacted,Y,2026-12-01,whatsapp,ignored\n';
    const { inputs, errors } = csvToLeadInputs(text);
    expect(errors).toEqual([]);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({
      name: 'Alice', phone: '91234567', source: 'PropertyGuru', intent: 'Rent', budgetMax: 4500,
      propertyTypes: ['Condo', 'HDB'], temperature: 'Hot', stage: 'Contacted', consentGiven: true, consentMethod: 'WhatsApp',
    });
    expect(inputs[0]).not.toHaveProperty('Extra');
  });

  it.each([['yes', true], ['y', true], ['TRUE', true], ['1', true], ['no', false], ['', false], ['0', false]])(
    'consentGiven %s -> %s', (v, expected) => {
      const extra = expected ? ',2026-12-01,Verbal' : ',,';
      const { inputs } = csvToLeadInputs(`name,consentGiven,consentDate,consentMethod\nA,${v}${extra}`);
      expect(inputs[0].consentGiven).toBe(expected);
    });

  it('Door Knock Lead source imports case-insensitively and round-trips through export', () => {
    const { inputs, errors } = csvToLeadInputs('name,source\nDina,door knock lead\n');
    expect(errors).toEqual([]);
    expect(inputs[0].source).toBe('Door Knock Lead');
    const lead = createLead({ name: 'Dina', source: 'Door Knock Lead' }, NOW);
    expect(csvToLeadInputs(leadsToCSV([lead])).inputs[0].source).toBe('Door Knock Lead');
  });

  it('defaults intent Buy, temperature Warm, stage New', () => {
    const { inputs } = csvToLeadInputs('name\nBob');
    expect(inputs[0]).toMatchObject({ intent: 'Buy', temperature: 'Warm', stage: 'New', propertyTypes: [] });
  });

  it('bad rows -> error with 1-based data row number, row skipped', () => {
    const text = 'name,phone,email,intent,temperature\n' +
      'Good,91234567,,,\n' + // 1
      ',81234567,,,\n' + // 2 missing name
      'BadPhone,71234567,,,\n' + // 3
      'BadEnum,,,lease,\n' + // 4
      '\n' + // blank line ignored
      'Good2,,g@x.com,,cold\n'; // 6
    const { inputs, errors } = csvToLeadInputs(text);
    expect(inputs.map((i) => i.name)).toEqual(['Good', 'Good2']);
    expect(errors.map((e) => e.row)).toEqual([2, 3, 4]);
    expect(errors[0].message).toMatch(/name/i);
    expect(errors[1].message).toMatch(/phone/i);
    expect(errors[2].message).toMatch(/intent/i);
  });

  it('Lost stage without lostReason is an error', () => {
    const { errors } = csvToLeadInputs('name,stage\nA,lost');
    expect(errors).toHaveLength(1);
    const ok = csvToLeadInputs('name,stage,lostReason\nA,lost,Budget mismatch');
    expect(ok.errors).toEqual([]);
    expect(ok.inputs[0]).toMatchObject({ stage: 'Lost', lostReason: 'Budget mismatch' });
  });

  it('quoted fields with commas/newlines import correctly', () => {
    const { inputs } = csvToLeadInputs('name,remarks\n"Tan, Alice","line1\nline2"');
    expect(inputs[0]).toMatchObject({ name: 'Tan, Alice', remarks: 'line1\nline2' });
  });
});

describe('csvToListingInputs', () => {
  it('parses a valid row with enums and money', () => {
    const { inputs, errors } = csvToListingInputs('address,listingType,price,bedrooms,propertyType,tenure,status\n1 Orchard Rd,sale,"S$1,200,000",3,condo,freehold,under offer');
    expect(errors).toEqual([]);
    expect(inputs[0]).toMatchObject({ address: '1 Orchard Rd', listingType: 'Sale', price: 1200000, bedrooms: 3, propertyType: 'Condo', tenure: 'Freehold', status: 'Under offer' });
  });

  it('missing price -> error for that row', () => {
    const { inputs, errors } = csvToListingInputs('address,listingType,price,bedrooms\nA,Sale,,3\nB,Rent,3500,2');
    expect(inputs.map((i) => i.address)).toEqual(['B']);
    expect(errors).toHaveLength(1);
    expect(errors[0].row).toBe(1);
    expect(errors[0].message).toMatch(/price/i);
  });

  it('Sold on a Rent listing is a row error', () => {
    const { errors } = csvToListingInputs('address,listingType,price,bedrooms,status\nA,Rent,3500,2,Sold');
    expect(errors).toHaveLength(1);
  });

  it('missing required column reported', () => {
    const { inputs, errors } = csvToListingInputs('address,listingType,bedrooms\nA,Sale,3');
    expect(inputs).toEqual([]);
    expect(errors.length).toBeGreaterThan(0);
  });
});
