/** Lists a screen has already read this session (the Feed marks "feed" when its session starts): a warm step that would read the same list ahead skips it. */
const listsRead = new Set<string>();
export function markListRead(name: string): void { listsRead.add(name); }
export function listWasRead(name: string): boolean { return listsRead.has(name); }
