import type { MeasuredColour, OutfitProfile, PieceSlot } from '@zewarhub/contracts';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { familyHex, familyLab, labToHex, rgbToLab, type Lab } from '../style/colour.js';
import {
  PER_STORE_IN_TOP,
  TOP,
  assembleLooks,
  balanceScore,
  colourScore,
  diversify,
  metalScore,
  rank,
  ruleMatch,
  wantedSlots,
  type Candidate,
} from './matching.js';
import { acceptPick, candidateFacts } from './outfit-prompts.js';
import {
  buildAnalysis,
  confirmedProfile,
  describeOutfit,
  measureOutfit,
  parseOutfitDraft,
  sameColour,
  type OutfitDraft,
} from './outfit-rules.js';
import { photoMeasures, prepareOutfitPhoto } from './photo-quality.js';

const colour = (family: MeasuredColour['family'], source = 'MEASURED' as const) => ({
  family,
  hex: familyHex(family),
  source,
});

const profile = (over: Partial<OutfitProfile> = {}): OutfitProfile => ({
  dressType: 'LEHENGA_CHOLI',
  colours: { base: colour('MAROON'), accent: colour('GREEN'), embroidery: null, dupatta: null },
  metallicWork: 'GOLD',
  workDensity: 'HEAVY',
  neckline: 'ROUND',
  occasion: 'BARAT',
  ...over,
});

let serial = 0;
const piece = (over: Partial<Candidate> = {}): Candidate => {
  serial += 1;
  return {
    productId: `00000000-0000-7000-8000-${String(serial).padStart(12, '0')}`,
    storeId: 'store-a',
    pieceTypes: ['NECKLACE'],
    metalTone: 'YELLOW',
    styleFamily: 'KUNDAN',
    heaviness: 'HEAVY',
    necklaceLength: 'CHOKER',
    earringType: null,
    occasions: ['BARAT'],
    stoneColours: ['GREEN'],
    measuredColours: [],
    priceMinor: 50_000_00,
    ...over,
  };
};

const measured = (lab: Lab, share: number, metallic = false): MeasuredColour => ({
  lab,
  hex: labToHex(lab),
  family: metallic ? 'GOLD' : 'GREEN',
  share,
  metallic,
});

describe('reading a description', () => {
  it('reads the dress, its colours by part, the work, the neckline and the occasion', () => {
    const read = describeOutfit(
      'Maroon lehenga with heavy gold zari and a mint green dupatta, high neck, for my barat',
    );
    expect(read).toEqual({
      dressType: 'LEHENGA_CHOLI',
      colours: { base: 'MAROON', dupatta: 'GREEN' },
      metallicWork: 'GOLD',
      workDensity: 'HEAVY',
      neckline: 'HIGH',
      occasion: 'BARAT',
    });
  });

  it('keeps two colours apart and counts a two-word colour once', () => {
    expect(describeOutfit('red and blue saree').colours).toEqual({ base: 'RED', accent: 'BLUE' });
    expect(describeOutfit('navy blue kurta').colours).toEqual({ base: 'NAVY' });
  });

  it('reads Urdu', () => {
    const read = describeOutfit('سرخ لہنگا، بھاری زری، مہندی کے لیے');
    expect(read.dressType).toBe('LEHENGA_CHOLI');
    expect(read.colours.base).toBe('RED');
    expect(read.metallicWork).toBe('GOLD');
    expect(read.occasion).toBe('MEHNDI');
  });

  it('leaves unknown fields empty instead of guessing', () => {
    expect(describeOutfit('a light pink suit')).toEqual({
      dressType: 'SHALWAR_KAMEEZ',
      colours: { base: 'PINK' },
      metallicWork: null,
      workDensity: null,
      neckline: null,
      occasion: null,
    });
    expect(describeOutfit(null).dressType).toBeNull();
  });
});

describe('building the analysis', () => {
  const rust = rgbToLab(183, 65, 14);
  const seen = {
    garment: [
      { lab: rust, hex: labToHex(rust), family: 'ORANGE' as const, share: 0.7, metallic: false },
      measured(familyLab('GOLD'), 0.2, true),
    ],
    dupatta: [],
    border: [],
  };
  const none = { value: null, confidence: 0.2 };
  const draft = (over: Partial<OutfitDraft> = {}): OutfitDraft => ({
    hasGarment: true,
    dressType: { value: 'ANARKALI', confidence: 0.9 },
    regions: { garment: null, dupatta: null, border: null },
    colours: { base: none, accent: none, embroidery: none, dupatta: none },
    metallicWork: { value: 'GOLD', confidence: 0.9 },
    workDensity: none,
    neckline: { value: 'V', confidence: 0.4 },
    occasion: none,
    ...over,
  });

  it('uses measured colours and asks when the customer said something else', () => {
    const a = buildAnalysis({
      draft: draft(),
      described: describeOutfit('maroon anarkali'),
      measured: seen,
      chosenOccasion: 'EID',
    });
    expect(a.profile.colours.base).toMatchObject({ family: 'ORANGE', source: 'MEASURED' });
    expect(a.questions).toEqual([
      { role: 'base', kind: 'DESCRIPTION', said: 'MAROON', measured: a.profile.colours.base },
    ]);
    // Metallic trim that differs from the cloth is the embroidery colour.
    expect(a.profile.colours.embroidery?.family).toBe('GOLD');
    expect(a.profile.occasion).toBe('EID');
    expect(a.usedPhoto).toBe(true);
  });

  it('leaves out an unsure answer and says "not visible"', () => {
    const a = buildAnalysis({
      draft: draft(),
      described: describeOutfit(null),
      measured: seen,
      chosenOccasion: null,
    });
    expect(a.profile.neckline).toBeNull();
    expect(a.confidence.neckline).toBe(0.4);
    expect(a.profile.dressType).toBe('ANARKALI');
  });

  it('asks when the model’s colour name and the pixels disagree, but not for near colours', () => {
    const named = (family: 'BLUE' | 'BROWN') =>
      buildAnalysis({
        draft: draft({
          colours: {
            base: { value: family, confidence: 0.9 },
            accent: none,
            embroidery: none,
            dupatta: none,
          },
        }),
        described: describeOutfit(null),
        measured: seen,
        chosenOccasion: null,
      }).questions;
    expect(named('BLUE')).toMatchObject([{ role: 'base', kind: 'NAME', said: 'BLUE' }]);
    expect(named('BROWN')).toEqual([]);
    expect(sameColour('RED', 'MAROON')).toBe(true);
    expect(sameColour('MAROON', 'ORANGE')).toBe(false);
  });

  it('works from a description alone', () => {
    const a = buildAnalysis({
      draft: null,
      described: describeOutfit('green kurta with silver work'),
      measured: null,
      chosenOccasion: null,
    });
    expect(a.profile.colours.base).toEqual(colour('GREEN', 'DESCRIPTION' as never));
    expect(a.profile.metallicWork).toBe('SILVER');
    expect(a.usedPhoto).toBe(false);
    expect(a.usedAi).toBe(false);
  });

  it('rejects a draft outside the vocabularies', () => {
    expect(
      parseOutfitDraft({ ...draft(), dressType: { value: 'TOGA', confidence: 1 } }),
    ).toBeNull();
    expect(parseOutfitDraft(draft())).not.toBeNull();
  });

  it('keeps a measured colour the customer left alone and replaces one they changed', () => {
    const analysed = profile().colours;
    const confirmed = confirmedProfile(
      {
        dressType: 'SAREE',
        colours: {
          base: { family: 'MAROON', hex: analysed.base?.hex },
          accent: { family: 'BLUE' },
          embroidery: null,
          dupatta: null,
        },
        metallicWork: null,
        workDensity: null,
        neckline: null,
        occasion: null,
        undertone: 'WARM',
        budgetMinor: null,
        slots: [],
      },
      profile(),
    );
    expect(confirmed.undertone).toBe('WARM');
    expect(confirmed.colours.base).toEqual(analysed.base);
    expect(confirmed.colours.accent).toEqual({
      family: 'BLUE',
      hex: familyHex('BLUE'),
      source: 'CUSTOMER',
    });
    expect(confirmed.dressType).toBe('SAREE');
  });
});

describe('measuring a photo by region', () => {
  it('measures the dress and the dupatta where the model said they are', async () => {
    const block = (w: number, h: number, r: number, g: number, b: number) =>
      sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } })
        .png()
        .toBuffer();
    const { data, info } = await sharp(await block(200, 200, 250, 250, 250))
      .composite([
        { input: await block(100, 120, 128, 0, 32), left: 40, top: 40 },
        { input: await block(40, 160, 60, 180, 120), left: 160, top: 20 },
      ])
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const grid = { width: info.width, height: info.height, data: new Uint8Array(data) };
    const seen = measureOutfit(grid, {
      garment: { x: 0.2, y: 0.2, w: 0.5, h: 0.6 },
      dupatta: { x: 0.8, y: 0.1, w: 0.2, h: 0.8 },
      border: null,
    });
    expect(seen.garment[0]?.family).toBe('MAROON');
    expect(seen.dupatta[0]?.family).toBe('GREEN');
    expect(seen.border).toEqual([]);
  });
});

describe('scoring', () => {
  it('rewards a stone that picks up the accent colour over one that clashes', () => {
    const echo = colourScore(profile(), piece({ stoneColours: ['GREEN'] }));
    expect(echo).toEqual({ score: 1, reason: { code: 'ECHO_ACCENT', colour: 'GREEN' } });
    const clash = colourScore(profile(), piece({ stoneColours: ['ORANGE'] }));
    expect(clash.score).toBeLessThan(0.6);
    expect(clash.reason).toBeNull();
  });

  it('uses measured stone colours, not just names, with CIEDE2000', () => {
    const near = rgbToLab(34, 150, 78);
    const c = piece({ stoneColours: [], measuredColours: [measured(near, 0.3)] });
    expect(colourScore(profile(), c).reason?.code).toBe('ECHO_ACCENT');
  });

  it('sees a contrast across the colour wheel, and treats pearls as neutral', () => {
    const blueDress = profile({
      colours: { base: colour('BLUE'), accent: null, embroidery: null, dupatta: null },
    });
    expect(colourScore(blueDress, piece({ stoneColours: ['ORANGE'] })).reason).toEqual({
      code: 'CONTRAST',
      colour: 'ORANGE',
    });
    expect(colourScore(blueDress, piece({ stoneColours: ['WHITE'] })).reason?.code).toBe('NEUTRAL');
    expect(colourScore(blueDress, piece({ stoneColours: [] })).reason).toEqual({ code: 'NEUTRAL' });
  });

  it('matches metal tone to the zari', () => {
    expect(metalScore(profile(), piece({ metalTone: 'YELLOW' }))).toEqual({
      score: 1,
      reason: { code: 'METAL_GOLD_WORK' },
    });
    expect(metalScore(profile(), piece({ metalTone: 'WHITE', styleFamily: null })).score).toBe(0.2);
    const silver = profile({ metallicWork: 'SILVER' });
    expect(metalScore(silver, piece({ metalTone: 'OXIDISED' })).score).toBe(0.9);
    expect(metalScore(profile({ metallicWork: null }), piece()).score).toBe(0.6);
  });

  it('lets an undertone the customer chose steer the metal tone, and never decides it for them', () => {
    const plain = profile({ metallicWork: null });
    const yellow = piece({ metalTone: 'YELLOW' });
    const white = piece({ metalTone: 'WHITE' });
    // With no metallic work to go by, the undertone decides.
    expect(metalScore({ ...plain, undertone: 'WARM' }, yellow)).toEqual({
      score: 0.9,
      reason: { code: 'UNDERTONE_WARM' },
    });
    expect(metalScore({ ...plain, undertone: 'WARM' }, white)).toEqual({
      score: 0.4,
      reason: null,
    });
    expect(metalScore({ ...plain, undertone: 'COOL' }, white).reason).toEqual({
      code: 'UNDERTONE_COOL',
    });
    // Neutral, or no choice, changes nothing.
    expect(metalScore({ ...plain, undertone: 'NEUTRAL' }, white)).toEqual(metalScore(plain, white));
    // With gold work it only nudges: gold still goes with gold.
    const cool = profile({ undertone: 'COOL' });
    expect(metalScore(cool, yellow).score).toBeGreaterThan(metalScore(cool, white).score);
    expect(metalScore(cool, yellow).score).toBeLessThan(metalScore(profile(), yellow).score);
    expect(metalScore(cool, yellow).reason).toEqual({ code: 'METAL_GOLD_WORK' });
    // An analysis never carries an undertone: only a confirmation can.
    const analysed = buildAnalysis({
      draft: null,
      described: describeOutfit('green kurta for a fair girl with warm skin'),
      measured: null,
      chosenOccasion: null,
    });
    expect(analysed.profile).not.toHaveProperty('undertone');
  });

  it('keeps necklaces off a closed neck under heavy work, and favours earrings', () => {
    const high = profile({ neckline: 'HIGH' });
    const necklace = balanceScore(high, piece(), ['NECK']);
    const earrings = balanceScore(high, piece({ pieceTypes: ['EARRINGS'] }), ['EARS']);
    expect(necklace.score).toBeLessThan(0.5);
    expect(earrings.score).toBeGreaterThan(0.9);
    expect(earrings.reason).toEqual({ code: 'NECK_HIGH' });
    expect(wantedSlots(high, [])).toEqual(['EARS', 'HEAD', 'HANDS']);
    expect(wantedSlots(high, ['NECK'])).toEqual(['NECK']);
  });

  it('suits a pendant to a V-neck and a choker to a boat neck', () => {
    const pendant = piece({ pieceTypes: ['PENDANT'], necklaceLength: null });
    expect(balanceScore(profile({ neckline: 'V' }), pendant, ['NECK']).reason?.code).toBe('NECK_V');
    expect(balanceScore(profile({ neckline: 'BOAT' }), piece(), ['NECK']).reason?.code).toBe(
      'NECK_BOAT',
    );
  });

  it('ranks the same way every time', () => {
    const pool = [piece(), piece({ metalTone: 'WHITE' }), piece({ stoneColours: ['ORANGE'] })];
    const order = rank(profile(), pool).map((s) => s.candidate.productId);
    expect(rank(profile(), [...pool].reverse()).map((s) => s.candidate.productId)).toEqual(order);
    expect(order[0]).toBe(pool[0]?.productId);
  });
});

describe('diversity and looks', () => {
  it('allows no more than two pieces from one store in the top ten', () => {
    const big = Array.from({ length: 12 }, () => piece({ storeId: 'big' }));
    const small = Array.from({ length: 9 }, (_, i) =>
      piece({ storeId: `small-${String(i)}`, metalTone: 'ROSE' }),
    );
    const out = diversify(rank(profile(), [...big, ...small]));
    const top = out.slice(0, TOP);
    expect(top.filter((s) => s.candidate.storeId === 'big')).toHaveLength(PER_STORE_IN_TOP);
    // Nothing is lost: the pieces moved down are still there, after the tenth place.
    expect(out).toHaveLength(21);
    expect(new Set(out.map((s) => s.candidate.productId)).size).toBe(21);
  });

  it('puts a look together from different places with metals that agree', () => {
    const necklace = piece();
    const earrings = piece({ pieceTypes: ['EARRINGS'], necklaceLength: null });
    const silverEarrings = piece({ pieceTypes: ['EARRINGS'], metalTone: 'WHITE' });
    const tikka = piece({ pieceTypes: ['MAANG_TIKKA'], necklaceLength: null });
    const wanted: PieceSlot[] = ['NECK', 'EARS', 'HEAD'];
    const looks = assembleLooks(
      rank(profile(), [necklace, earrings, silverEarrings, tikka]),
      wanted,
    );
    const first = looks[0]?.map((s) => s.candidate.productId) ?? [];
    expect(first).toHaveLength(3);
    expect(first).toEqual(
      expect.arrayContaining([necklace.productId, earrings.productId, tikka.productId]),
    );
    expect(first).not.toContain(silverEarrings.productId);
    for (const look of looks) {
      const slots = look.flatMap((s) => s.slots);
      expect(new Set(slots).size).toBe(slots.length);
    }
  });

  it('only ever returns the candidates it was given', () => {
    const pool = [piece(), piece({ pieceTypes: ['EARRINGS'] }), piece({ pieceTypes: ['RING'] })];
    const { match } = ruleMatch(profile(), pool, []);
    const ids = new Set(pool.map((c) => c.productId));
    const out = [...match.looks.flatMap((l) => l.pieces), ...match.singles];
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((p) => ids.has(p.productId))).toBe(true);
    expect(ruleMatch(profile(), [], []).match).toEqual({ looks: [], singles: [] });
  });

  it('leaves out pieces for places the customer did not ask for', () => {
    const { match } = ruleMatch(
      profile(),
      [piece(), piece({ pieceTypes: ['EARRINGS'] })],
      ['EARS'],
    );
    expect(match.singles.map((p) => p.slots)).toEqual([['EARS']]);
  });
});

describe('checking the model’s pick', () => {
  const pool = [
    piece(),
    piece({ pieceTypes: ['EARRINGS'], necklaceLength: null }),
    piece({ pieceTypes: ['CHOKER'] }),
  ];
  const wanted: PieceSlot[] = ['NECK', 'EARS'];
  const { ranked, match: rules } = ruleMatch(profile(), pool, wanted);
  const id = (productId: string | undefined) =>
    `c${String(ranked.findIndex((s) => s.candidate.productId === productId) + 1)}`;
  const [necklace, earrings, choker] = pool.map((p) => id(p.productId)) as [string, string, string];
  const accept = (json: unknown) => acceptPick(json, ranked, wanted, rules, profile());

  it('keeps a valid look with its sentences', () => {
    const out = accept({
      looks: [
        {
          reason: 'Gold and emerald for a maroon lehenga.',
          pieces: [
            { id: necklace, reason: 'The emeralds pick up the green.' },
            { id: earrings, reason: 'They match the necklace.' },
          ],
        },
      ],
      singles: [{ id: earrings, reason: 'Statement earrings.' }],
    });
    expect(out?.looks).toHaveLength(1);
    expect(out?.looks[0]?.text).toBe('Gold and emerald for a maroon lehenga.');
    expect(out?.looks[0]?.pieces.map((p) => p.text)).toEqual([
      'The emeralds pick up the green.',
      'They match the necklace.',
    ]);
    // The rules fill the singles the model left out.
    expect(out?.singles.length).toBe(rules.singles.length);
  });

  it('drops a look that names a piece which is not a candidate', () => {
    const out = accept({
      looks: [
        {
          reason: 'A look.',
          pieces: [
            { id: necklace, reason: 'Fine.' },
            { id: 'c999', reason: 'A diamond tiara from another shop.' },
          ],
        },
      ],
      singles: [{ id: 'made-up', reason: 'Not real.' }],
    });
    // Nothing the model said was usable, so the rule-based match stands.
    expect(out).toBeNull();
  });

  it('refuses two pieces for the same place', () => {
    const out = accept({
      looks: [
        {
          reason: 'A look.',
          pieces: [
            { id: necklace, reason: 'One.' },
            { id: choker, reason: 'Two on the neck.' },
            { id: earrings, reason: 'Three.' },
          ],
        },
      ],
      singles: [],
    });
    expect(out?.looks[0]?.pieces.map((p) => p.slots)).toEqual([['NECK'], ['EARS']]);
  });

  it('leaves out a sentence with a figure that is not in the data', () => {
    const price = candidateFacts(ranked)[0]?.priceRs ?? 0;
    const out = accept({
      looks: [],
      singles: [
        { id: necklace, reason: 'Only Rs 123,456 today, half its usual price.' },
        { id: earrings, reason: `Costs Rs ${String(price)}.` },
      ],
    });
    expect(out?.singles[0]?.text).toBeNull();
    expect(out?.singles[0]?.reasons.length).toBeGreaterThan(0);
    expect(out?.singles[1]?.text).toBe(`Costs Rs ${String(price)}.`);
    // With no usable looks from the model, the rules' looks are kept.
    expect(out?.looks).toEqual(rules.looks);
  });

  it('ignores an answer in the wrong shape', () => {
    expect(accept({ looks: 'none' })).toBeNull();
    expect(accept(null)).toBeNull();
  });
});

describe('photo quality', () => {
  const block = (w: number, h: number, r: number, g: number, b: number) =>
    sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } })
      .png()
      .toBuffer();
  const dress = async (size = 800) =>
    sharp(await block(size, size, 245, 245, 245))
      .composite([
        { input: await block(size / 2, size / 2, 128, 0, 32), left: size / 4, top: size / 4 },
        { input: await block(size / 8, size / 2, 212, 175, 55), left: size / 4, top: size / 4 },
      ])
      .jpeg()
      .toBuffer();

  it('accepts a clear photo and re-encodes it as WebP within the size limit', async () => {
    const big = await sharp(await dress(800))
      .resize(2400, 2400)
      .jpeg()
      .toBuffer();
    const out = await prepareOutfitPhoto(big);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const meta = await sharp(out.bytes).metadata();
    expect(meta.format).toBe('webp');
    expect(Math.max(meta.width, meta.height)).toBe(1568);
    expect(meta.exif).toBeUndefined();
  });

  it('turns away a blurred photo with that reason', async () => {
    const sharpOne = await dress();
    const blurred = await sharp(sharpOne).blur(14).jpeg().toBuffer();
    expect((await photoMeasures(sharpOne)).sharpness).toBeGreaterThan(
      (await photoMeasures(blurred)).sharpness * 10,
    );
    expect(await prepareOutfitPhoto(blurred)).toEqual({ ok: false, reason: 'BLURRY' });
  });

  it('turns away a dark photo, a tiny one and a file that is not a photo', async () => {
    const dark = await sharp(await dress())
      .linear(0.08, 0)
      .jpeg()
      .toBuffer();
    expect(await prepareOutfitPhoto(dark)).toEqual({ ok: false, reason: 'DARK' });
    expect(await prepareOutfitPhoto(await dress(200))).toEqual({ ok: false, reason: 'TOO_SMALL' });
    expect(await prepareOutfitPhoto(Buffer.from('not a photo'))).toEqual({
      ok: false,
      reason: 'UNREADABLE',
    });
  });
});
