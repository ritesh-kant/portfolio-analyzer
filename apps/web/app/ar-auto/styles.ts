/** The class names the parts of /ar-auto share. */

/** Columns a phone leaves out, so the result always fits. */
export const wide = 'hidden sm:table-cell';
export const th = 'whitespace-nowrap px-2 py-2 text-left text-[12px] sm:px-2.5 font-normal text-[#9598a1]';
export const td = 'whitespace-nowrap px-2 py-2.5 sm:px-2.5';
/** The result column stays in view when the list is wider than its place. */
export const pinned = 'sticky right-0';
export const focus = 'rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7ea4ff]';
export const toggle = (on: boolean) => `min-h-8 rounded px-3 text-[13px] font-semibold ${on ? 'bg-[#2a2e39] text-white' : 'text-[#9598a1] hover:text-white'} ${focus}`;
export const panel = 'rounded-lg border border-[#2a2e39] bg-[#171b26]';
export const heading = 'text-[16px] font-bold text-white';
export const muted = 'text-[#9598a1]';
/** A row of a list where one can be picked. */
export const line = (on: boolean) => `cursor-pointer border-b border-[#1f2430] last:border-0 ${on ? 'bg-[#1e2a4a]' : 'bg-[#171b26] hover:bg-[#1e222d]'}`;
