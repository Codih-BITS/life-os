export const CATEGORIES = ['Food', 'Groceries', 'Travel', 'College', 'Shopping', 'Subscriptions', 'Fun', 'Health', 'Friends', 'Other'];
export const MEMORY_KINDS = ['Website', 'Video', 'Document', 'Picture', 'Note', 'Code', 'Idea'];
export const WRITTEN = MEMORY_KINDS.filter((k) => k !== 'Picture'); // what something typed or pasted can be
export const UNNAMED = 'Picture'; // what a picture is called until it has been read
export const CONFIDENCE = [50, 60, 70, 80, 90, 99];
export const AREAS = ['College', 'Career', 'Money', 'People', 'Health', 'Projects', 'Other'];
