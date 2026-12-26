// The page loads on offer. Each was recorded by tools/record.js on a GitHub machine.
export const PAGES = [
  ['wikipedia', 'Wikipedia: “Internet”', 'A modern page, close to the reader'],
  ['cern', 'The first website', 'CERN, Geneva, as it was in 1992'],
  ['spacejam', 'Space Jam, 1996', 'A movie site nobody switched off'],
  ['iceland', 'University of Iceland', 'Everything comes from Reykjavík'],
  ['tokyo', 'University of Tokyo', 'Look where it really comes from'],
  ['tonga', 'Government of Tonga', 'One long cable across the Pacific'],
  ['bombay', 'IIT Bombay', 'Halfway around the world, file by file'],
  ['nairobi', 'University of Nairobi', 'Two oceans away, many times over'],
  ['saopaulo', 'University of São Paulo', 'Straight down the Americas'],
  ['weather', 'weather.com', 'A downpour'],
].map(([id, name, note]) => ({ id, name, note }));
