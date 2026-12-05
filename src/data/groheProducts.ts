import { GroheProduct } from '../types';

export function getDefaultDiscountForSegment(segment?: string, fallback: number = 35): number {
  if (!segment) return fallback;
  const seg = segment.trim().toUpperCase();
  switch (seg) {
    case 'G2': return 25;
    case 'G3': return 35;
    case 'G4': return 40;
    case 'G5': return 45;
    case 'G7': return 50;
    default: return fallback;
  }
}

// All products are exclusively loaded from the user's authentic CSV imports and Firestore database.
// No hardcoded sample or fabricated placeholder products are stored in the codebase.
export const SAMPLE_GROHE_PRODUCTS: GroheProduct[] = [];

export const GROHE_DESIGN_GROUPS: string[] = [
  "Allure Brilliant",
  "Allure",
  "Atrio",
  "Grandera",
  "Essence",
  "Lineare",
  "Eurocube",
  "Plus",
  "Grohtherm",
  "Grohtherm SmartControl",
  "Euphoria",
  "Euphoria SmartControl",
  "Rainshower",
  "Rainshower SmartActive",
  "Rainshower SmartControl",
  "Eurosmart Cosmopolitan",
  "Eurosmart",
  "Concetto",
  "Eurostyle",
  "BauEdge",
  "BauLoop",
  "BauFlow",
  "BauClassic",
  "Tempesta",
  "Tempesta-F",
  "Rapid SL",
  "Uniset",
  "Skate Cosmopolitan",
  "Arena Cosmopolitan",
  "Nova Cosmopolitan",
  "Essentials",
  "BauCosmopolitan",
  "Selection",
  "Minta",
  "Zedra",
  "K7",
  "Sensia"
];

export const GROHE_PRODUCT_TYPES: string[] = [
  "Basin Mixer",
  "Bath & Shower",
  "Thermostatic Mixer",
  "Shower System",
  "Overhead Shower",
  "Hand Shower",
  "Shower Accessories",
  "Flush Plate",
  "Installation System",
  "Kitchen Mixer",
  "Health Faucet",
  "Accessories",
  "Bath Spout",
  "Shower Toilet"
];
