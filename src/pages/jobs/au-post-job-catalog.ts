import type { JobCreateForm } from './job-helpers';

/**
 * Australian road freight catalog & plain-English copy for the guided `/post-job` flow.
 * Validated against AU freight marketplaces (Truckit, Loadshift, Ofload), NHVR / HVNL
 * mass & dimension rules, ADG Code 7.9, and Australian Standard CHEP/Loscam pallets
 * (1165 × 1165 mm, metric dock heights 1.2–1.3 m).
 */

export type GuestPostStepId =
  | 'what'
  | 'size'
  | 'route'
  | 'timing'
  | 'access'
  | 'truck'
  | 'receiver'
  | 'review';

export type GuestPostStepMeta = {
  id: GuestPostStepId;
  shortLabel: string;
  question: string;
  helper: string;
};

export const GUEST_POST_STEPS: readonly GuestPostStepMeta[] = [
  {
    id: 'what',
    shortLabel: 'Freight type',
    question: 'What are you moving?',
    helper: 'Pick the closest match — we’ll tailor the next questions and match the right truck.',
  },
  {
    id: 'size',
    shortLabel: 'Size & weight',
    question: 'How big and heavy is the load?',
    helper: 'Approximate weight and dimensions let us calculate the safest vehicle class.',
  },
  {
    id: 'route',
    shortLabel: 'Pickup & delivery',
    question: 'Where is it being picked up and delivered?',
    helper: 'Enter Australian street addresses so we can calculate road distance and route tolls.',
  },
  {
    id: 'timing',
    shortLabel: 'Pickup time',
    question: 'When should the carrier collect it?',
    helper: 'Times are shown in the pickup state’s local time.',
  },
  {
    id: 'access',
    shortLabel: 'Site access',
    question: 'What is truck access and loading like?',
    helper: 'Helps carriers bring the right truck and avoids futile trip or waiting fees.',
  },
  {
    id: 'truck',
    shortLabel: 'Truck & estimate',
    question: 'Your recommended truck & price guide',
    helper: 'Verified Australian carriers will bid on your job — you choose the bid you want.',
  },
  {
    id: 'receiver',
    shortLabel: 'Receiver',
    question: 'Who is receiving the freight?',
    helper: 'We send delivery updates and digital Proof of Delivery (POD) to this contact.',
  },
  {
    id: 'review',
    shortLabel: 'Review & post',
    question: 'Review your job before posting',
    helper: 'Check the details below. Next, create your free CLOX account to publish for carrier bids.',
  },
] as const;

export type EverydayFreightTileId =
  | 'PALLETS'
  | 'BOXES_GENERAL'
  | 'REEFER'
  | 'TIMBER'
  | 'STEEL'
  | 'HEAVY_GROUP'
  | 'CONTAINERS'
  | 'LIQUID'
  | 'HIGH_VALUE'
  | 'WASTE';

export type FreightTileMeta = {
  id: EverydayFreightTileId;
  tier: 'everyday' | 'specialised';
  title: string;
  examples: string;
  /** Maps directly to CLOX backend `loadTypes` parent code (null for HEAVY_GROUP which reveals 3 sub-cards). */
  parentCode: string | null;
  /** Default subtype to pre-select so the sender is never blocked. */
  defaultSubtype: string | null;
  /** Optional AU compliance/equipment note shown when selected. */
  auNote?: string;
};

export const AU_FREIGHT_TILES: readonly FreightTileMeta[] = [
  {
    id: 'PALLETS',
    tier: 'everyday',
    title: 'Palletised Freight',
    examples: 'Standard Australian pallets (1165 × 1165 mm), wrapped retail stock, FMCG',
    parentCode: 'GENERAL',
    defaultSubtype: 'GENERAL:PALLETISED',
  },
  {
    id: 'BOXES_GENERAL',
    tier: 'everyday',
    title: 'Boxes & General Freight',
    examples: 'Loose cartons, crates, furniture, commercial goods',
    parentCode: 'GENERAL',
    defaultSubtype: 'GENERAL:CARTONS',
  },
  {
    id: 'REEFER',
    tier: 'everyday',
    title: 'Chilled or Frozen (Reefer)',
    examples: 'Fresh produce, dairy, meat, frozen food, pharma',
    parentCode: 'REEFER',
    defaultSubtype: 'REEFER:CHILLED',
    auNote: 'Matched only with carriers running refrigerated (Reefer) vehicles.',
  },
  {
    id: 'TIMBER',
    tier: 'everyday',
    title: 'Timber & Building Materials',
    examples: 'Timber packs, gyprock, bricks, pavers, roofing',
    parentCode: 'TIMBER',
    defaultSubtype: 'TIMBER:TIMBER_PACKS',
  },
  {
    id: 'STEEL',
    tier: 'everyday',
    title: 'Steel & Metal',
    examples: 'Steel coils, reo bar, plates, sheets, aluminium',
    parentCode: 'STEEL',
    defaultSubtype: 'STEEL:SHEETS',
    auNote: 'Requires heavy transport chains and certified Load Restraint Guide tie-downs.',
  },
  {
    id: 'HEAVY_GROUP',
    tier: 'everyday',
    title: 'Machinery, Vehicles or Oversize',
    examples: 'Excavators, forklifts, cars, long beams, plant gear',
    parentCode: null,
    defaultSubtype: null,
  },
  {
    id: 'CONTAINERS',
    tier: 'specialised',
    title: 'Shipping Containers (Port / Wharf)',
    examples: '20ft or 40ft containers — loaded, empty, or reefer',
    parentCode: 'CONTAINERS',
    defaultSubtype: 'CONTAINERS:FT20',
    auNote: 'Requires skeletal/sideloader trailer and port terminal / 1-Stop booking access.',
  },
  {
    id: 'LIQUID',
    tier: 'specialised',
    title: 'Liquids, Drums & IBCs',
    examples: '200L drums, 1,000L IBC pods, oils, paints, food-grade',
    parentCode: 'LIQUID',
    defaultSubtype: 'LIQUID:IBCS',
    auNote: 'Requires spill containment / bunding equipment (or tanker for bulk).',
  },
  {
    id: 'HIGH_VALUE',
    tier: 'specialised',
    title: 'High-Value or Fragile',
    examples: 'Electronics, medical devices, lab or precision gear',
    parentCode: 'HIGH_VALUE',
    defaultSubtype: 'HIGH_VALUE:ELECTRONICS',
    auNote: 'Matched with carriers offering careful handling and verified delivery sign-off.',
  },
  {
    id: 'WASTE',
    tier: 'specialised',
    title: 'Waste & Recycling',
    examples: 'Construction waste, scrap metal, EPA-tracked loads',
    parentCode: 'WASTE',
    defaultSubtype: 'WASTE:CONSTRUCTION',
    auNote: 'EPA / state waste transport licensing applies where regulated.',
  },
] as const;

export type HeavySubOption = {
  parentCode: 'HEAVY_MACHINERY' | 'VEHICLES_PLANT' | 'OVERSIZE';
  title: string;
  examples: string;
  defaultSubtype: string;
  auNote: string;
};

export const AU_HEAVY_SUB_OPTIONS: readonly HeavySubOption[] = [
  {
    parentCode: 'VEHICLES_PLANT',
    title: 'Vehicles & Mobile Plant',
    examples: 'Forklifts, excavators, skid steers, cars, tractors',
    defaultSubtype: 'VEHICLES_PLANT:FORKLIFTS',
    auNote: 'Tilt-tray, car carrier, or float with ramps/winch.',
  },
  {
    parentCode: 'HEAVY_MACHINERY',
    title: 'Heavy Industrial Machinery',
    examples: 'Generators, engines, factory & mining equipment',
    defaultSubtype: 'HEAVY_MACHINERY:MACHINERY',
    auNote: 'High-payload flatbed, drop-deck, or low loader.',
  },
  {
    parentCode: 'OVERSIZE',
    title: 'Oversize / Over-Dimension (OSOM)',
    examples: 'Long steel beams, pipes, precast concrete, wide loads',
    defaultSubtype: 'OVERSIZE:LONG_STEEL',
    auNote: 'Flatbed/extendable trailer required. Oversize permits or pilot escort may apply.',
  },
] as const;

export type AuPalletPreset = {
  id: string;
  label: string;
  subLabel: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  defaultUnitKg: number;
};

export const AU_PALLET_PRESETS: readonly AuPalletPreset[] = [
  {
    id: 'chep',
    label: 'CHEP Pallet',
    subLabel: '1165 × 1165 mm · Blue hire pallet',
    lengthCm: 116.5,
    widthCm: 116.5,
    heightCm: 120,
    defaultUnitKg: 500,
  },
  {
    id: 'loscam',
    label: 'Loscam Pallet',
    subLabel: '1165 × 1165 mm · Red hire pallet',
    lengthCm: 116.5,
    widthCm: 116.5,
    heightCm: 120,
    defaultUnitKg: 500,
  },
  {
    id: 'plain',
    label: 'Plain Pallet',
    subLabel: '1165 × 1165 mm · Non-hire / white pallet',
    lengthCm: 116.5,
    widthCm: 116.5,
    heightCm: 120,
    defaultUnitKg: 500,
  },
] as const;

export const AU_LIQUID_PRESETS: readonly AuPalletPreset[] = [
  {
    id: 'drum_200l',
    label: '200L Drum',
    subLabel: '60 × 60 × 90 cm',
    lengthCm: 60,
    widthCm: 60,
    heightCm: 90,
    defaultUnitKg: 220,
  },
  {
    id: 'ibc_1000l',
    label: '1,000L IBC Pod',
    subLabel: '120 × 100 × 115 cm',
    lengthCm: 120,
    widthCm: 100,
    heightCm: 115,
    defaultUnitKg: 1050,
  },
] as const;

export const AU_GENERAL_QUICK_SIZES: readonly AuPalletPreset[] = [
  {
    id: 'carton',
    label: 'Carton (50 × 40 × 40 cm)',
    subLabel: '~20 kg',
    lengthCm: 50,
    widthCm: 40,
    heightCm: 40,
    defaultUnitKg: 20,
  },
  {
    id: 'half_skid',
    label: 'Half Skid (60 × 60 × 90 cm)',
    subLabel: '~150 kg',
    lengthCm: 60,
    widthCm: 60,
    heightCm: 90,
    defaultUnitKg: 150,
  },
  {
    id: 'au_pallet',
    label: 'Standard AU Pallet (1165 × 1165 mm)',
    subLabel: '~500 kg',
    lengthCm: 116.5,
    widthCm: 116.5,
    heightCm: 120,
    defaultUnitKg: 500,
  },
] as const;

/**
 * Only show quick-fill size chips when relevant to the load category chosen on Q1.
 * Heavy / bulk categories (Steel, Timber, Machinery, Vehicles, Oversize, Waste) skip
 * generic pallet/carton presets so the sender isn't shown irrelevant buttons.
 */
export function getQuickSizesForTile(
  tileId: EverydayFreightTileId,
): { heading: string; items: readonly AuPalletPreset[] } | null {
  if (tileId === 'LIQUID') {
    return { heading: 'Common packaging (tap to fill)', items: AU_LIQUID_PRESETS };
  }
  if (tileId === 'BOXES_GENERAL' || tileId === 'REEFER' || tileId === 'HIGH_VALUE') {
    return { heading: 'Common sizes (tap to fill)', items: AU_GENERAL_QUICK_SIZES };
  }
  return null;
}

export const AU_CONTAINER_PRESETS: readonly AuPalletPreset[] = [
  {
    id: 'container_20ft',
    label: '20ft Container',
    subLabel: '6.06 × 2.44 × 2.59 m',
    lengthCm: 606,
    widthCm: 244,
    heightCm: 259,
    defaultUnitKg: 12000,
  },
  {
    id: 'container_40ft',
    label: '40ft Container',
    subLabel: '12.19 × 2.44 × 2.59 m',
    lengthCm: 1219,
    widthCm: 244,
    heightCm: 259,
    defaultUnitKg: 20000,
  },
] as const;

export const AU_SITE_ACCESS_OPTIONS: ReadonlyArray<{
  value: JobCreateForm['siteManeuverability'];
  title: string;
  description: string;
}> = [
  {
    value: 'TIGHT_STREET',
    title: 'Tight or residential street',
    description: 'Narrow access, tight turning circle, residential or CBD kerbside (suits vans & rigid trucks).',
  },
  {
    value: 'STANDARD_INDUSTRIAL',
    title: 'Standard commercial / industrial street',
    description: 'Regular industrial estate or warehouse driveway with standard truck turning space.',
  },
  {
    value: 'WIDE_YARD',
    title: 'Wide yard or distribution centre',
    description: 'Large depot or DC with drive-through turnaround (suitable for semi-trailers & B-doubles).',
  },
] as const;

export const AU_SITE_LOADING_OPTIONS: ReadonlyArray<{
  value: JobCreateForm['siteFacility'];
  title: string;
  description: string;
}> = [
  {
    value: 'RAISED_DOCK',
    title: 'Raised loading dock (1.2–1.3 m)',
    description: 'Standard Australian warehouse dock height for level rear roll-on loading.',
  },
  {
    value: 'GROUND_LEVEL',
    title: 'Ground level (no dock)',
    description: 'Driveway, hardstand, or street-level loading — tail-lift or hand unload if no forklift on site.',
  },
  {
    value: 'FORKLIFT_REQUIRED',
    title: 'Forklift available on site',
    description: 'Site has a forklift to load/unload freight from the side (tautliner/flatbed) or rear.',
  },
] as const;

/** Infer which everyday tile matches a saved `loadTypes` + `loadTypeSubtypes` pair. */
export function resolveActiveFreightTile(
  loadTypes: readonly string[],
  loadTypeSubtypes: readonly string[],
): EverydayFreightTileId {
  const nonDg = loadTypes.find((c) => c !== 'DG') ?? 'GENERAL';
  if (nonDg === 'GENERAL') {
    if (loadTypeSubtypes.includes('GENERAL:PALLETISED')) return 'PALLETS';
    return 'BOXES_GENERAL';
  }
  if (nonDg === 'HEAVY_MACHINERY' || nonDg === 'VEHICLES_PLANT' || nonDg === 'OVERSIZE') {
    return 'HEAVY_GROUP';
  }
  const direct = AU_FREIGHT_TILES.find((t) => t.parentCode === nonDg);
  return direct?.id ?? 'PALLETS';
}
