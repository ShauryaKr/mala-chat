/**
 * Runs a server function next to the database (Mumbai) instead of next to the person. These functions ask the database
 * several things in a row, so from far away one long trip is much quicker than several. Written in the address, because
 * the header for it isn't allowed from the website.
 */
const REGION = 'ap-south-1';
export const nearDatabase = (name: string) => `${name}?forceFunctionRegion=${REGION}`;
