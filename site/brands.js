// One name for each brand, however a station or feed writes it.
const BRANDS = [['7-Eleven', /7.?eleven/i], ['Ampol', /ampol|eg australia/i], ['Shell', /shell|reddy express/i], ['BP', /\bbp\b/i], ['United', /\bunited\b/i], ['Mobil', /mobil/i],
  ['Metro', /\bmetro\b/i], ['Liberty', /liberty/i], ['Caltex', /caltex/i], ['Costco', /costco/i], ['APCO', /\bapco\b/i], ['Vibe', /\bvibe\b/i]];
export const brandNames = BRANDS.map(b => b[0]);
export const brandOf = name => BRANDS.find(b => b[1].test(name))?.[0] ?? name;
