import { describe, it, expect } from 'vitest';
import { TEMPLATE_FIELDS, buildContext, mergeTemplate, DEFAULT_TEMPLATES } from '../../app/js/core/templates.js';
import { sg } from './helpers.js';

const lead = { name: 'Alice Mary Tan', phone: '91234567', email: 'alice@x.com', intent: 'Buy', budgetMin: 800000, budgetMax: 1000000 };
const listing = { address: '123 Tampines St 11', price: 1250000, listingType: 'Sale', bedrooms: 3, propertyType: 'Condo', sizeSqft: 1200 };
const viewing = { startAt: sg(2026, 12, 14, 15).toISOString() };
const agent = { name: 'Jane Agent', phone: '+65 8123 4567' };

describe('templates', () => {
  it('TEMPLATE_FIELDS lists the §3.10 paths', () => {
    expect(TEMPLATE_FIELDS).toEqual(['lead.name', 'lead.firstName', 'lead.phone', 'lead.email', 'lead.budget',
      'listing.address', 'listing.price', 'listing.bedrooms', 'listing.type', 'listing.propertyType', 'listing.size',
      'viewing.time', 'viewing.date', 'agent.name', 'agent.phone']);
  });

  it('merges all fields', () => {
    const ctx = buildContext({ lead, listing, viewing, agent });
    const body = TEMPLATE_FIELDS.map((f) => `${f}=[{{${f}}}]`).join('\n');
    const { text, missing } = mergeTemplate(body, ctx);
    expect(missing).toEqual([]);
    expect(text).toBe([
      'lead.name=[Alice Mary Tan]',
      'lead.firstName=[Alice]',
      'lead.phone=[+65 9123 4567]',
      'lead.email=[alice@x.com]',
      'lead.budget=[S$800,000 – S$1,000,000]',
      'listing.address=[123 Tampines St 11]',
      'listing.price=[S$1,250,000]',
      'listing.bedrooms=[3 beds]',
      'listing.type=[Sale]',
      'listing.propertyType=[Condo]',
      'listing.size=[1,200 sqft]',
      'viewing.time=[Mon, 14 Dec 2026, 3:00 pm]',
      'viewing.date=[Mon, 14 Dec 2026]',
      'agent.name=[Jane Agent]',
      'agent.phone=[+65 8123 4567]',
    ].join('\n'));
  });

  it('whitespace inside braces is allowed', () => {
    const ctx = buildContext({ lead });
    expect(mergeTemplate('Hi {{ lead.firstName }}! {{lead.firstName  }} {{  lead.firstName}}', ctx).text).toBe('Hi Alice! Alice Alice');
  });

  it("unknown path -> '' and listed in missing", () => {
    const r = mergeTemplate('A{{lead.nickname}}B', buildContext({ lead }));
    expect(r.text).toBe('AB');
    expect(r.missing).toEqual(['lead.nickname']);
  });

  it('repeated placeholder renders each time and missing is deduped, in order of appearance', () => {
    const r = mergeTemplate('{{agent.name}} {{lead.name}} {{x.y}} {{agent.name}} {{x.y}}', buildContext({ lead }));
    expect(r.text).toBe(' Alice Mary Tan   ');
    expect(r.missing).toEqual(['agent.name', 'x.y']);
    expect(mergeTemplate('{{lead.firstName}}/{{lead.firstName}}', buildContext({ lead })).text).toBe('Alice/Alice');
  });

  it('missing viewing -> viewing.time in missing', () => {
    const r = mergeTemplate(DEFAULT_TEMPLATES.find((t) => t.name === 'Viewing confirmation').body, buildContext({ lead, listing, agent }));
    expect(r.missing).toEqual(['viewing.time']);
    expect(r.text).toBe('Hi Alice, confirming our viewing at 123 Tampines St 11 on . See you there! – Jane Agent');
  });

  it('firstName of a single-word / padded name', () => {
    expect(buildContext({ lead: { name: '  Bob  ' } })['lead.firstName']).toBe('Bob');
  });

  it('Rent price /mo and Rent budget', () => {
    const ctx = buildContext({ lead: { name: 'A', intent: 'Rent', budgetMax: 4000 }, listing: { ...listing, listingType: 'Rent', price: 3500 } });
    expect(mergeTemplate('{{listing.price}} {{lead.budget}}', ctx).text).toBe('S$3,500/mo Up to S$4,000/mo');
  });

  it('listing.bedrooms is formatBedrooms (studio)', () => {
    expect(buildContext({ listing: { ...listing, bedrooms: 0 } })['listing.bedrooms']).toBe('Studio');
  });

  it('empty agent name is missing, not literal', () => {
    const r = mergeTemplate('– {{agent.name}}', buildContext({ agent: { name: '', phone: '' } }));
    expect(r).toEqual({ text: '– ', missing: ['agent.name'] });
  });

  it('5 default templates with the spec names', () => {
    expect(DEFAULT_TEMPLATES.map((t) => t.name)).toEqual(['Intro', 'Viewing confirmation', 'Viewing reminder', 'Post-viewing follow-up', 'New listing match']);
    const r = mergeTemplate(DEFAULT_TEMPLATES[4].body, buildContext({ lead, listing, agent }));
    expect(r.text).toBe('Hi Alice, a new listing may suit you: 123 Tampines St 11, 3 beds, S$1,250,000. Keen to view? – Jane Agent');
    expect(r.missing).toEqual([]);
  });
});
