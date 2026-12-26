/**
 * S4WN — Nation Loader
 *
 * Discovers nation packs under assets/nations/ at startup and registers them
 * with `NationRegistry`. Built-in fallback nations are registered from
 * hardcoded defaults if no JSON files are found (e.g., in dev without assets).
 *
 * Loading path: `/nations/{id}/nation.json` (served by Vite/Caddy).
 */

import { NationRegistry, NationManifest } from './NationRegistry';
import { NationValidator } from './NationValidator';

/** Built-in fallback manifests used when nation.json can't be loaded. */
const BUILT_IN_MANIFESTS: NationManifest[] = [
  {
    version: 1, id: 'romans',
    name: { en: 'Romans', de: 'Römer' },
    description: { en: 'Roman Empire — masters of engineering and military discipline.' },
    visuals: { color: '#cc3333', secondary: '#ff6644', emoji: '🏛️', uiTheme: 'stone',
      particles: { dustColor: [0.6, 0.5, 0.4], magicColor: [0.8, 0.2, 0.2], constructionSpark: [1, 0.8, 0.2] },
      terrainModifiers: {} },
    economy: { livestock: { kind: 'sheep', building: 'sheep_ranch', product: 'meat' },
      divine: { crop: 'grapes', rawResource: 'grapes', processedInto: 'wine', building: 'vineyard', processor: 'wine_press' },
      munitions: null, startingResources: { wood: 40, stone: 30, food: 20, gold: 0, iron: 0, coal: 0, sulfur: 0 },
      resourceBonuses: { wood: 1, stone: 1.1, food: 1, gold: 1, iron: 1 } },
    units: { worker: { model: '', texture: '', animations: '', icon: '', stats: { hp: 50, speed: 2.5, carryCapacity: 10 } },
      soldier: { model: '', texture: '', animations: '', icon: '', stats: { hp: 80, speed: 3, attack: 12, defence: 8, range: 1 } },
      archer: { model: '', texture: '', animations: '', icon: '', stats: { hp: 60, speed: 2.8, attack: 10, defence: 4, range: 6 } },
      settler: { model: '', texture: '', animations: '', icon: '', stats: { hp: 40, speed: 2, carryCapacity: 15 } },
      special: { kind: 'medic', displayName: { en: 'Medic' }, description: { en: 'Heals nearby infantry.' },
        model: '', texture: '', animations: '', icon: '', stats: { hp: 45, speed: 2.5, healRate: 3, healRange: 3 } } },
    buildings: { categories: [], overrides: { keep: { category: 'military', model: 'models/buildings/keep.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/keep.png' }, sheep_ranch: { category: 'food', model: 'models/buildings/sheep_ranch.glb', texture: 'textures/buildings/thatch.png', icon: 'icons/buildings/sheep_ranch.png' }, vineyard: { category: 'food', model: 'models/buildings/vineyard.glb', texture: 'textures/buildings/timber.png', icon: 'icons/buildings/vineyard.png' }, wine_press: { category: 'food', model: 'models/buildings/wine_press.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/wine_press.png' } } }, balancing: { buildSpeedMultiplier: 1, unitTrainSpeedMultiplier: 1, resourceGatherMultiplier: 1,
      combatDamageMultiplier: 1, territoryExpansionRate: 1, populationGrowthRate: 1,
      startingUnits: { worker: 6, soldier: 4, settler: 2 } },
    specialResources: {}, techTree: { nodes: [] },
    ai: { aggression: 0.5, expansionism: 0.7, economyFocus: 0.6, preferredUnits: ['soldier', 'archer'] },
  },
  {
    version: 1, id: 'vikings',
    name: { en: 'Vikings', de: 'Wikinger' },
    description: { en: 'Viking Raiders — masters of the sea and mead.' },
    visuals: { color: '#3366cc', secondary: '#6699ff', emoji: '⚔️', uiTheme: 'wood',
      particles: { dustColor: [0.5, 0.5, 0.55], magicColor: [0.3, 0.3, 0.9], constructionSpark: [0.6, 0.7, 1] },
      terrainModifiers: {} },
    economy: { livestock: { kind: 'pig', building: 'pig_ranch', product: 'meat' },
      divine: { crop: 'honey', rawResource: 'honey', processedInto: 'mead', building: 'apiary', processor: 'mead_maker' },
      munitions: null, startingResources: { wood: 40, stone: 30, food: 25, gold: 0, iron: 5, coal: 0, sulfur: 0 },
      resourceBonuses: { wood: 1.1, stone: 1, food: 1, gold: 1, iron: 1.1 } },
    units: { worker: { model: '', texture: '', animations: '', icon: '', stats: { hp: 50, speed: 2.5, carryCapacity: 10 } },
      soldier: { model: '', texture: '', animations: '', icon: '', stats: { hp: 80, speed: 3, attack: 12, defence: 8, range: 1 } },
      archer: { model: '', texture: '', animations: '', icon: '', stats: { hp: 60, speed: 2.8, attack: 10, defence: 4, range: 6 } },
      settler: { model: '', texture: '', animations: '', icon: '', stats: { hp: 40, speed: 2, carryCapacity: 15 } },
      special: { kind: 'axe_warrior', displayName: { en: 'Axe Warrior' }, description: { en: 'High-damage shock troop.' },
        model: '', texture: '', animations: '', icon: '', stats: { hp: 100, speed: 2.8, attack: 20, defence: 10, range: 1 } } },
    buildings: { categories: [], overrides: { keep: { category: 'military', model: 'models/buildings/keep.glb', texture: 'textures/buildings/timber.png', icon: 'icons/buildings/keep.png' }, pig_ranch: { category: 'food', model: 'models/buildings/pig_ranch.glb', texture: 'textures/buildings/thatch.png', icon: 'icons/buildings/pig_ranch.png' }, apiary: { category: 'food', model: 'models/buildings/apiary.glb', texture: 'textures/buildings/timber.png', icon: 'icons/buildings/apiary.png' }, mead_maker: { category: 'food', model: 'models/buildings/mead_maker.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/mead_maker.png' } } }, balancing: { buildSpeedMultiplier: 1, unitTrainSpeedMultiplier: 1, resourceGatherMultiplier: 1,
      combatDamageMultiplier: 1.05, territoryExpansionRate: 1, populationGrowthRate: 1,
      startingUnits: { worker: 6, soldier: 5, settler: 2 } },
    specialResources: {}, techTree: { nodes: [] },
    ai: { aggression: 0.8, expansionism: 0.6, economyFocus: 0.4, preferredUnits: ['axe_warrior', 'soldier'] },
  },
  {
    version: 1, id: 'incas',
    name: { en: 'Incas', de: 'Inka', fr: 'Incas', es: 'Incas' },
    description: {
      en: 'Inca Empire — masters of polygonal stonework, mountain terraces, and gold.',
      de: 'Inka-Reich — Meister der Quaderstein-Baukunst, Bergterrassen und des Goldes.',
    },
    visuals: { color: '#2db87a', secondary: '#66e0a8', emoji: '☀️', uiTheme: 'gold',
      particles: { dustColor: [0.6, 0.55, 0.42], magicColor: [0.2, 0.85, 0.5], constructionSpark: [1, 0.85, 0.3] },
      terrainModifiers: {} },
    economy: { livestock: { kind: 'llama', building: 'llama_ranch', product: 'meat' },
      divine: { crop: 'maize', rawResource: 'maize', processedInto: 'chicha', building: 'maize_terrace', processor: 'chicha_brewery' },
      munitions: null,
      startingResources: { wood: 35, stone: 40, food: 25, gold: 8, iron: 0, coal: 5, sulfur: 0 },
      resourceBonuses: { wood: 0.95, stone: 1.2, food: 1.15, gold: 1.2, iron: 0.95 } },
    units: { worker: { model: '', texture: '', animations: '', icon: '', stats: { hp: 50, speed: 2.5, carryCapacity: 10 } },
      soldier: { model: '', texture: '', animations: '', icon: '', stats: { hp: 80, speed: 3.1, attack: 12, defence: 8, range: 1 } },
      archer: { model: '', texture: '', animations: '', icon: '', stats: { hp: 60, speed: 2.9, attack: 10, defence: 4, range: 6 } },
      settler: { model: '', texture: '', animations: '', icon: '', stats: { hp: 40, speed: 2.1, carryCapacity: 15 } },
      special: { kind: 'slinger', displayName: { en: 'Andean Slinger', de: 'Anden-Schleuderer' }, description: { en: 'Hurls high-impact mountain stones at enemies.' },
        model: '', texture: '', animations: '', icon: '', stats: { hp: 55, speed: 3.0, attack: 11, defence: 4, range: 6 } } },
    buildings: { categories: [], overrides: {
      keep: { category: 'military', model: 'models/buildings/keep.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/keep.png' },
      llama_ranch: { category: 'food', model: 'models/buildings/llama_ranch.glb', texture: 'textures/buildings/thatch.png', icon: 'icons/buildings/llama_ranch.png' },
      maize_terrace: { category: 'food', model: 'models/buildings/maize_terrace.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/maize_terrace.png' },
      chicha_brewery: { category: 'food', model: 'models/buildings/chicha_brewery.glb', texture: 'textures/buildings/thatch.png', icon: 'icons/buildings/chicha_brewery.png' },
    } },
    balancing: { buildSpeedMultiplier: 1.05, unitTrainSpeedMultiplier: 1, resourceGatherMultiplier: 1.05,
      combatDamageMultiplier: 1, territoryExpansionRate: 1.05, populationGrowthRate: 1,
      startingUnits: { worker: 6, soldier: 4, settler: 2 } },
    specialResources: {}, techTree: { nodes: [] },
    ai: { aggression: 0.45, expansionism: 0.75, economyFocus: 0.75, preferredUnits: ['slinger', 'soldier'] },
  },
  {
    version: 1, id: 'egyptians',
    name: { en: 'Egyptians', de: 'Ägypter', fr: 'Égyptiens', es: 'Egipcios' },
    description: {
      en: 'Kingdom of the Nile — builders of sandstone pyramids and fertile granaries.',
      de: 'Reich am Nil — Erbauer von Sandsteinpyramiden und reichen Kornspeichern.',
    },
    visuals: { color: '#e8b838', secondary: '#ffd86b', emoji: '🔺', uiTheme: 'gold',
      particles: { dustColor: [0.78, 0.68, 0.45], magicColor: [0.95, 0.8, 0.25], constructionSpark: [1, 0.88, 0.35] },
      terrainModifiers: {} },
    economy: { livestock: { kind: 'goat', building: 'goat_ranch', product: 'meat' },
      divine: { crop: 'dates', rawResource: 'dates', processedInto: 'date_beer', building: 'date_grove', processor: 'date_brewery' },
      munitions: null,
      startingResources: { wood: 30, stone: 42, food: 30, gold: 4, iron: 0, coal: 0, sulfur: 0 },
      resourceBonuses: { wood: 0.9, stone: 1.15, food: 1.2, gold: 1.05, iron: 0.95 } },
    units: { worker: { model: '', texture: '', animations: '', icon: '', stats: { hp: 50, speed: 2.5, carryCapacity: 10 } },
      soldier: { model: '', texture: '', animations: '', icon: '', stats: { hp: 82, speed: 2.9, attack: 13, defence: 8, range: 1 } },
      archer: { model: '', texture: '', animations: '', icon: '', stats: { hp: 60, speed: 2.8, attack: 11, defence: 4, range: 6 } },
      settler: { model: '', texture: '', animations: '', icon: '', stats: { hp: 40, speed: 2, carryCapacity: 15 } },
      special: { kind: 'khopesh_guard', displayName: { en: 'Khopesh Guard', de: 'Chopesche-Wache' }, description: { en: 'Elite guard armed with curved bronze blades.' },
        model: '', texture: '', animations: '', icon: '', stats: { hp: 95, speed: 2.9, attack: 17, defence: 9, range: 1 } } },
    buildings: { categories: [], overrides: {
      keep: { category: 'military', model: 'models/buildings/keep.glb', texture: 'textures/buildings/sandstone.png', icon: 'icons/buildings/keep.png' },
      goat_ranch: { category: 'food', model: 'models/buildings/goat_ranch.glb', texture: 'textures/buildings/adobe.png', icon: 'icons/buildings/goat_ranch.png' },
      date_grove: { category: 'food', model: 'models/buildings/date_grove.glb', texture: 'textures/buildings/adobe.png', icon: 'icons/buildings/date_grove.png' },
      date_brewery: { category: 'food', model: 'models/buildings/date_brewery.glb', texture: 'textures/buildings/sandstone.png', icon: 'icons/buildings/date_brewery.png' },
    } },
    balancing: { buildSpeedMultiplier: 1.05, unitTrainSpeedMultiplier: 1, resourceGatherMultiplier: 1.05,
      combatDamageMultiplier: 1, territoryExpansionRate: 1, populationGrowthRate: 1.05,
      startingUnits: { worker: 6, soldier: 4, settler: 2 } },
    specialResources: {}, techTree: { nodes: [] },
    ai: { aggression: 0.45, expansionism: 0.7, economyFocus: 0.8, preferredUnits: ['khopesh_guard', 'archer'] },
  },
  {
    version: 1, id: 'ottomans',
    name: { en: 'Ottomans', de: 'Osmanen', fr: 'Ottomans', es: 'Otomanos' },
    description: {
      en: 'Ottoman Sultanate — masters of domed architecture, forged steel, and gunpowder.',
      de: 'Osmanisches Sultanat — Meister der Kuppelbaukunst, des Stahls und des Schießpulvers.',
    },
    visuals: { color: '#c93b6b', secondary: '#e86f99', emoji: '🌙', uiTheme: 'stone',
      particles: { dustColor: [0.68, 0.58, 0.48], magicColor: [0.9, 0.3, 0.45], constructionSpark: [1, 0.82, 0.32] },
      terrainModifiers: {} },
    economy: { livestock: { kind: 'sheep', building: 'sheep_ranch', product: 'meat' },
      divine: { crop: 'coffee', rawResource: 'coffee', processedInto: 'spiced_coffee', building: 'coffee_house', processor: 'roastery' },
      munitions: { kind: 'gunpowder', building: 'powder_mill', inputs: { sulfur: 2, coal: 1 }, outputs: { gunpowder: 1 } },
      startingResources: { wood: 35, stone: 30, food: 20, gold: 4, iron: 6, coal: 6, sulfur: 5 },
      resourceBonuses: { wood: 1, stone: 1, food: 1, gold: 1.05, iron: 1.15, coal: 1.15, sulfur: 1.2 } },
    units: { worker: { model: '', texture: '', animations: '', icon: '', stats: { hp: 50, speed: 2.5, carryCapacity: 10 } },
      soldier: { model: '', texture: '', animations: '', icon: '', stats: { hp: 85, speed: 3, attack: 13, defence: 9, range: 1 } },
      archer: { model: '', texture: '', animations: '', icon: '', stats: { hp: 60, speed: 2.9, attack: 12, defence: 4, range: 6 } },
      settler: { model: '', texture: '', animations: '', icon: '', stats: { hp: 40, speed: 2, carryCapacity: 15 } },
      special: { kind: 'janissary', displayName: { en: 'Janissary', de: 'Janitschar' }, description: { en: 'Disciplined elite musketeer and saber guard.' },
        model: '', texture: '', animations: '', icon: '', stats: { hp: 88, speed: 2.8, attack: 19, defence: 7, range: 5 } } },
    buildings: { categories: [], overrides: {
      keep: { category: 'military', model: 'models/buildings/keep.glb', texture: 'textures/buildings/marble.png', icon: 'icons/buildings/keep.png' },
      sheep_ranch: { category: 'food', model: 'models/buildings/sheep_ranch.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/sheep_ranch.png' },
      coffee_house: { category: 'food', model: 'models/buildings/coffee_house.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/coffee_house.png' },
      roastery: { category: 'food', model: 'models/buildings/roastery.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/roastery.png' },
      powder_mill: { category: 'mining', model: 'models/buildings/powder_mill.glb', texture: 'textures/buildings/metal.png', icon: 'icons/buildings/powder_mill.png' },
    } },
    balancing: { buildSpeedMultiplier: 1, unitTrainSpeedMultiplier: 1.05, resourceGatherMultiplier: 1,
      combatDamageMultiplier: 1.05, territoryExpansionRate: 1, populationGrowthRate: 1,
      startingUnits: { worker: 6, soldier: 4, settler: 2 } },
    specialResources: { gunpowder: { displayName: { en: 'Gunpowder' }, craftedAt: 'powder_mill', inputs: { sulfur: 2, coal: 1 }, outputs: { gunpowder: 1 }, icon: '' } },
    techTree: { nodes: [] },
    ai: { aggression: 0.7, expansionism: 0.65, economyFocus: 0.6, preferredUnits: ['janissary', 'soldier'] },
  },
  {
    version: 1, id: 'greeks',
    name: { en: 'Greeks', de: 'Griechen', fr: 'Grecs', es: 'Griegos' },
    description: {
      en: 'Greek City-States — builders of marble temples, olive groves, and stalwart phalanxes.',
      de: 'Griechische Stadtstaaten — Erbauer von Marmortempeln, Olivenhainen und Phalanxen.',
    },
    visuals: { color: '#3b9ed8', secondary: '#74c2f0', emoji: '🏺', uiTheme: 'stone',
      particles: { dustColor: [0.75, 0.75, 0.72], magicColor: [0.25, 0.65, 0.95], constructionSpark: [0.95, 0.92, 0.55] },
      terrainModifiers: {} },
    economy: { livestock: { kind: 'goat', building: 'goat_ranch', product: 'meat' },
      divine: { crop: 'olives', rawResource: 'olives', processedInto: 'olive_oil', building: 'olive_grove', processor: 'olive_press' },
      munitions: null,
      startingResources: { wood: 35, stone: 38, food: 22, gold: 6, iron: 2, coal: 0, sulfur: 0 },
      resourceBonuses: { wood: 1, stone: 1.15, food: 1.05, gold: 1.1, iron: 1 } },
    units: { worker: { model: '', texture: '', animations: '', icon: '', stats: { hp: 50, speed: 2.5, carryCapacity: 10 } },
      soldier: { model: '', texture: '', animations: '', icon: '', stats: { hp: 85, speed: 2.9, attack: 12, defence: 10, range: 1 } },
      archer: { model: '', texture: '', animations: '', icon: '', stats: { hp: 60, speed: 2.8, attack: 11, defence: 4, range: 6 } },
      settler: { model: '', texture: '', animations: '', icon: '', stats: { hp: 40, speed: 2, carryCapacity: 15 } },
      special: { kind: 'hoplite', displayName: { en: 'Hoplite', de: 'Hoplit' }, description: { en: 'Bronze-shielded spearman unbreakable in formation.' },
        model: '', texture: '', animations: '', icon: '', stats: { hp: 100, speed: 2.7, attack: 15, defence: 13, range: 1 } } },
    buildings: { categories: [], overrides: {
      keep: { category: 'military', model: 'models/buildings/keep.glb', texture: 'textures/buildings/marble.png', icon: 'icons/buildings/keep.png' },
      goat_ranch: { category: 'food', model: 'models/buildings/goat_ranch.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/goat_ranch.png' },
      olive_grove: { category: 'food', model: 'models/buildings/olive_grove.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/olive_grove.png' },
      olive_press: { category: 'food', model: 'models/buildings/olive_press.glb', texture: 'textures/buildings/marble.png', icon: 'icons/buildings/olive_press.png' },
    } },
    balancing: { buildSpeedMultiplier: 1, unitTrainSpeedMultiplier: 1, resourceGatherMultiplier: 1,
      combatDamageMultiplier: 1, territoryExpansionRate: 1, populationGrowthRate: 1,
      startingUnits: { worker: 6, soldier: 4, settler: 2 } },
    specialResources: {}, techTree: { nodes: [] },
    ai: { aggression: 0.5, expansionism: 0.65, economyFocus: 0.7, preferredUnits: ['hoplite', 'archer'] },
  },
  {
    version: 1, id: 'trojans',
    name: { en: 'Trojans', de: 'Trojaner' },
    description: { en: 'Trojan Warriors — masters of defense and siege warfare.' },
    visuals: { color: '#cc9933', secondary: '#ffcc66', emoji: '🐴', uiTheme: 'gold',
      particles: { dustColor: [0.7, 0.6, 0.4], magicColor: [1, 0.9, 0.3], constructionSpark: [1, 0.9, 0.4] },
      terrainModifiers: {} },
    economy: { livestock: { kind: 'geese', building: 'goose_ranch', product: 'meat' },
      divine: { crop: 'sunflowers', rawResource: 'sunflowers', processedInto: 'sunflower_oil', building: 'sunflower_field', processor: 'oil_press' },
      munitions: { kind: 'explosive_arrows', building: 'weapon_foundry', inputs: { sulfur: 1, iron: 2, wood: 1 }, outputs: { explosive_arrows: 5 } },
      startingResources: { wood: 35, stone: 35, food: 20, gold: 5, iron: 5, coal: 0, sulfur: 0 },
      resourceBonuses: { wood: 1, stone: 1.1, food: 1, gold: 1.1, iron: 1.1, sulfur: 1 } },
    units: { worker: { model: '', texture: '', animations: '', icon: '', stats: { hp: 50, speed: 2.5, carryCapacity: 10 } },
      soldier: { model: '', texture: '', animations: '', icon: '', stats: { hp: 85, speed: 2.8, attack: 11, defence: 10, range: 1 } },
      archer: { model: '', texture: '', animations: '', icon: '', stats: { hp: 60, speed: 2.8, attack: 10, defence: 4, range: 6 } },
      settler: { model: '', texture: '', animations: '', icon: '', stats: { hp: 40, speed: 2, carryCapacity: 15 } },
      special: { kind: 'backpack_catapult', displayName: { en: 'Backpack Catapult' }, description: { en: 'Long-range light artillery.' },
        model: '', texture: '', animations: '', icon: '', stats: { hp: 35, speed: 1.5, attack: 30, defence: 2, range: 8, splashRadius: 1 } } },
    buildings: { categories: [], overrides: { keep: { category: 'military', model: 'models/buildings/keep.glb', texture: 'textures/buildings/marble.png', icon: 'icons/buildings/keep.png' }, goose_ranch: { category: 'food', model: 'models/buildings/goose_ranch.glb', texture: 'textures/buildings/thatch.png', icon: 'icons/buildings/goose_ranch.png' }, sunflower_field: { category: 'food', model: 'models/buildings/sunflower_field.glb', texture: 'textures/buildings/adobe.png', icon: 'icons/buildings/sunflower_field.png' }, oil_press: { category: 'food', model: 'models/buildings/oil_press.glb', texture: 'textures/buildings/stone.png', icon: 'icons/buildings/oil_press.png' }, weapon_foundry: { category: 'military', model: 'models/buildings/weapon_foundry.glb', texture: 'textures/buildings/metal.png', icon: 'icons/buildings/weapon_foundry.png' }, donkey_ranch: { category: 'food', model: 'models/buildings/donkey_ranch.glb', texture: 'textures/buildings/thatch.png', icon: 'icons/buildings/donkey_ranch.png' } } }, balancing: { buildSpeedMultiplier: 1.05, unitTrainSpeedMultiplier: 1, resourceGatherMultiplier: 1,
      combatDamageMultiplier: 1, territoryExpansionRate: 0.9, populationGrowthRate: 1,
      startingUnits: { worker: 6, soldier: 4, settler: 2 } },
    specialResources: { explosive_arrows: { displayName: { en: 'Explosive Arrows' }, craftedAt: 'weapon_foundry', inputs: { sulfur: 1, iron: 2, wood: 1 }, outputs: { explosive_arrows: 5 }, icon: '' } },
    techTree: { nodes: [] },
    ai: { aggression: 0.4, expansionism: 0.5, economyFocus: 0.6, preferredUnits: ['backpack_catapult', 'soldier'] },
  },
];

/**
 * Discover and register nations from asset packs and built-in fallbacks.
 */
export class NationLoader {
  private static loaded = false;

  /**
   * Bootstrap the registry: load built-in nations, then try to fetch
   * JSON packs from the web server. Call once during startup.
   */
  static async discover(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;

    const registry = NationRegistry.instance;
    registry.reset();

    // 1. Register base 4 built-in fallbacks (indices 0..3: romans, vikings, incas, trojans).
    const baseIds = new Set(['romans', 'vikings', 'incas', 'trojans']);
    const orderedBase = ['romans', 'vikings', 'incas', 'trojans']
      .map((id) => BUILT_IN_MANIFESTS.find((m) => m.id === id))
      .filter((m): m is NationManifest => Boolean(m));
    for (const m of orderedBase) {
      const report = NationValidator.validateManifest(m);
      if (report.valid) {
        registry.register(m, `nations/${m.id}/`);
      } else {
        console.warn(`[NationLoader] Built-in "${m.id}" failed validation:`, report.errors);
      }
    }

    // 2. Register Dark Tribe at index 4 (external pack or fallback).
    await this.discoverExternal(registry);

    // 3. Register expansion playable factions (indices 5..7: egyptians, ottomans, greeks).
    const orderedExpansion = ['egyptians', 'ottomans', 'greeks']
      .map((id) => BUILT_IN_MANIFESTS.find((m) => m.id === id))
      .filter((m): m is NationManifest => Boolean(m) && !baseIds.has(m!.id));
    for (const m of orderedExpansion) {
      const report = NationValidator.validateManifest(m);
      if (report.valid) {
        registry.register(m, `nations/${m.id}/`);
      } else {
        console.warn(`[NationLoader] Built-in "${m.id}" failed validation:`, report.errors);
      }
    }
  }

  /** Get the manifest for a specific nation ID */
  static getManifest(id: string): NationManifest | undefined {
    const registry = NationRegistry.instance;
    const nation = registry.get(id);
    return nation?.manifest;
  }

  /** Scan for external nation packs. */
  private static async discoverExternal(registry: NationRegistry): Promise<void> {
    const knownIds = ['dark']; // Additional built-in not in base 4
    for (const id of knownIds) {
      try {
        const resp = await fetch(`/nations/${id}/nation.json`);
        if (!resp.ok) continue;
        const json: unknown = await resp.json();
        if (this.validateManifest(json)) {
          const manifest = json as NationManifest;
          if (!registry.get(manifest.id)) {
            registry.register(manifest, `nations/${manifest.id}/`);
          }
        }
      } catch {
        // File not found or parse error — skip silently.
      }
    }

    // If Dark Tribe wasn't loaded from JSON, register a fallback.
    if (!registry.get('dark')) {
      const darkManifest: NationManifest = {
        version: 1, id: 'dark',
        name: { en: 'Dark Tribe', de: 'Dunkler Stamm' },
        description: { en: 'The Dark Tribe — NPC antagonist faction.' },
        visuals: { color: '#9933cc', secondary: '#cc66ff', emoji: '🌑', uiTheme: 'dark',
          particles: { dustColor: [0.3, 0.2, 0.3], magicColor: [0.6, 0.2, 0.8], constructionSpark: [0.5, 0.1, 0.5] },
          terrainModifiers: {} },
        economy: { livestock: { kind: 'dark_beast', building: 'dark_beast_pen', product: 'dark_meat' },
          divine: { crop: 'dark_herbs', rawResource: 'dark_herbs', processedInto: 'dark_elixir', building: 'dark_garden', processor: 'dark_cauldron' },
          munitions: null, startingResources: { wood: 50, stone: 50, food: 15, gold: 10, iron: 10, coal: 5, sulfur: 5 },
          resourceBonuses: { wood: 1.2, stone: 1.2, food: 1, gold: 1, iron: 1 } },
        units: { worker: { model: '', texture: '', animations: '', icon: '', stats: { hp: 55, speed: 2.3, carryCapacity: 12 } },
          soldier: { model: '', texture: '', animations: '', icon: '', stats: { hp: 90, speed: 3, attack: 14, defence: 6, range: 1 } },
          archer: { model: '', texture: '', animations: '', icon: '', stats: { hp: 65, speed: 2.8, attack: 12, defence: 3, range: 6 } },
          settler: { model: '', texture: '', animations: '', icon: '', stats: { hp: 45, speed: 2, carryCapacity: 15 } },
          special: { kind: 'dark_mage', displayName: { en: 'Dark Mage' }, description: { en: 'Ranged spellcaster with lifesteal.' },
            model: '', texture: '', animations: '', icon: '', stats: { hp: 40, speed: 2.2, attack: 18, defence: 3, range: 5, lifesteal: 0.3 } } },
        buildings: { categories: [], overrides: {} }, balancing: { buildSpeedMultiplier: 1.2, unitTrainSpeedMultiplier: 1.1, resourceGatherMultiplier: 1.1,
          combatDamageMultiplier: 1.1, territoryExpansionRate: 0.8, populationGrowthRate: 0.9,
          startingUnits: { worker: 8, soldier: 6, settler: 1 } },
        specialResources: {}, techTree: { nodes: [] },
        ai: { aggression: 0.9, expansionism: 0.3, economyFocus: 0.3, preferredUnits: ['dark_mage', 'soldier'] },
      };
      const darkReport = NationValidator.validateManifest(darkManifest);
      if (darkReport.valid) {
        registry.register(darkManifest, 'nations/dark/');
      } else {
        console.warn('[NationLoader] Dark Tribe fallback failed validation:', darkReport.errors);
      }
    }
  }

  /** Lightweight validation of a loaded manifest. */
  static validateManifest(json: unknown): json is NationManifest {
    if (!json || typeof json !== 'object') return false;
    const m = json as Record<string, unknown>;
    return (
      typeof m.id === 'string' &&
      m.id.length > 0 &&
      typeof m.name === 'object' &&
      m.name !== null &&
      typeof m.visuals === 'object' &&
      m.visuals !== null &&
      typeof (m.visuals as Record<string, unknown>).color === 'string'
    );
  }
}
