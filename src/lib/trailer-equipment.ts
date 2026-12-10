export type TrailerBodyType =
  | 'TAUTLINER'
  | 'PANTECH'
  | 'DROP_DECK'
  | 'FLATBED'
  | 'REEFER'
  | 'CONTAINER';

export type TrailerBodyOption = {
  code: TrailerBodyType;
  label: string;
  shortLabel: string;
  description: string;
};

export const TRAILER_BODY_OPTIONS: TrailerBodyOption[] = [
  {
    code: 'TAUTLINER',
    label: 'Tautliner (Curtainsider)',
    shortLabel: 'Tautliner',
    description: 'Sliding side curtains for forklift side-loading; often fitted with rear barn doors.',
  },
  {
    code: 'PANTECH',
    label: 'Pantech (Enclosed)',
    shortLabel: 'Pantech',
    description: 'Rigid-walled enclosed trailer with rear doors (pair with Mezz Decks for mezz-floor pantech).',
  },
  {
    code: 'DROP_DECK',
    label: 'Drop-Deck',
    shortLabel: 'Drop-Deck',
    description: 'Lower main deck for taller loads or double-stacked mezzanine pallets under 4.3 m.',
  },
  {
    code: 'FLATBED',
    label: 'Flatbed / Open Deck',
    shortLabel: 'Flatbed',
    description: 'Open deck for crane, oversize, steel, or machinery freight.',
  },
  {
    code: 'REEFER',
    label: 'Refrigerated (Reefer)',
    shortLabel: 'Reefer',
    description: 'Temperature-controlled insulated trailer.',
  },
  {
    code: 'CONTAINER',
    label: 'Container / Skel',
    shortLabel: 'Container',
    description: 'Skeletal or container-carrying trailer.',
  },
];

/** Sender-selectable trailer body options for SEMI / BDOUBLE jobs. */
export const SENDER_TRAILER_BODY_OPTIONS: TrailerBodyOption[] = TRAILER_BODY_OPTIONS.filter((o) =>
  ['TAUTLINER', 'PANTECH', 'DROP_DECK', 'FLATBED'].includes(o.code),
);

export function isTrailerEquipmentClass(vehicleClass?: string | null): boolean {
  const code = vehicleClass?.trim().toUpperCase() ?? '';
  return code === 'SEMI' || code === 'BDOUBLE';
}

export function formatTrailerBodyLabel(code?: string | null): string | null {
  if (!code) return null;
  const hit = TRAILER_BODY_OPTIONS.find((o) => o.code === code.toUpperCase());
  return hit ? hit.label : code.replace(/_/g, ' ');
}

export function formatTrailerRequirementBadge(code?: string | null): string | null {
  if (!code) return null;
  const hit = TRAILER_BODY_OPTIONS.find((o) => o.code === code.toUpperCase());
  return `${hit ? hit.shortLabel : code.replace(/_/g, ' ')} required`;
}

export type PalletCapacityGuidance = {
  classLabel: string;
  standardRange: string;
  mezzRange: string;
  summaryLine: string;
  disclaimer: string;
};

export const PALLET_CAPACITY_DISCLAIMER =
  'Approximate capacity — depends on pallet size, height, and weight limits. Your actual pallet count and weight drive the booking and price.';

export function getPalletCapacityGuidance(vehicleClass?: string | null): PalletCapacityGuidance | null {
  const code = vehicleClass?.trim().toUpperCase() ?? '';
  if (code === 'BDOUBLE') {
    return {
      classLabel: 'B-Double',
      standardRange: '34–36 standard pallets',
      mezzRange: '52–70 pallets with mezz decks',
      summaryLine: 'Approximate capacity: 34–36 standard pallets · 52–70 pallets with mezz decks',
      disclaimer: PALLET_CAPACITY_DISCLAIMER,
    };
  }
  if (code === 'SEMI') {
    return {
      classLabel: 'Semi-Trailer',
      standardRange: '22 standard pallets',
      mezzRange: 'up to 40–44 pallets with mezz decks',
      summaryLine: 'Approximate capacity: 22 standard pallets · up to 40–44 pallets with mezz decks',
      disclaimer: PALLET_CAPACITY_DISCLAIMER,
    };
  }
  return null;
}
