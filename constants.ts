export interface StyleRule {
  id: string;
  label: string;
  description: string;
  color: string;
  regex: RegExp;
  replacement?: string;
  priority: number; // Higher priority wins overlaps
}

// These rules are heuristic-heavy by necessity.
// Fully client-side style analysis is inherently limited, and regex-based checks are a pragmatic tradeoff here.
// Improvements and additional rules are very welcome.
export const STYLE_RULES: StyleRule[] = [
  {
    id: 'passive',
    label: 'Passive Voice',
    description: 'Passive voice often makes sentences wordy and vague. Use the active voice.',
    color:
      'bg-[#34c759]/14 text-[#1e7e34] dark:bg-[#30d158]/20 dark:text-[#6ee7b7] border-b-2 border-[#34c759]/75 dark:border-[#30d158]/75 rounded-[2px]',
    regex:
      /\b(am|are|is|was|were|be|been|being)\s+(\w+ed|drawn|shown|taken|thrown|eaten|written|seen|done|gone)\b/gi,
    priority: 10,
  },
  {
    id: 'weak-verb',
    label: 'Weak Verb',
    description: 'Weak verbs (be-verbs) describe state, not action. Try a stronger verb.',
    color:
      'bg-[#af52de]/14 text-[#7c2da8] dark:bg-[#bf5af2]/20 dark:text-[#d8b4fe] border-b-2 border-[#af52de]/75 dark:border-[#bf5af2]/75 rounded-[2px]',
    regex: /\b(is|are|was|were|be|been|being)\b/gi,
    priority: 5,
  },
  {
    id: 'adverb',
    label: 'Adverb',
    description: 'Adverbs can be a sign of weak verbs. "She ran quickly" -> "She sprinted".',
    color:
      'bg-[#0071e3]/12 text-[#0055ad] dark:bg-[#0a84ff]/20 dark:text-[#7cc4ff] border-b-2 border-[#0071e3]/75 dark:border-[#0a84ff]/75 rounded-[2px]',
    regex: /\b\w{2,}ly\b/gi,
    priority: 6,
  },
  {
    id: 'filler',
    label: 'Filler Word',
    description: 'Filler words add clutter without meaning.',
    color:
      'bg-[#ffcc00]/22 text-[#8a6500] dark:bg-[#ffd60a]/20 dark:text-[#fde047] border-b-2 border-[#ff9500]/80 dark:border-[#ffd60a]/75 rounded-[2px]',
    regex:
      /\b(just|very|really|literally|basically|actually|virtually|totally|essentially|absolute|obviously)\b/gi,
    priority: 7,
  },
  {
    id: 'nominalization',
    label: 'Hidden Verb',
    description:
      'Often shows up as a light verb + noun phrase (e.g., "make a decision" -> "decide"). This check is a heuristic, not a dictionary.',
    color:
      'bg-[#ff2d55]/12 text-[#b91c48] dark:bg-[#ff375f]/20 dark:text-[#fda4af] border-b-2 border-[#ff2d55]/75 dark:border-[#ff375f]/75 rounded-[2px]',
    // Match common "light verb" + nominalization phrases instead of any standalone -tion/-ment/-ance/-ence noun.
    // This dramatically reduces false positives like "distance" or "sentence".
    regex:
      /\b(?:make|makes|made|making|take|takes|took|taking|give|gives|gave|giving|have|has|had|having|do|does|did|doing|perform|performs|performed|performing|conduct|conducts|conducted|conducting)\b(?:[ \t]+(?:an?|the))?[ \t]+(?:\w+[ \t]+){0,2}\w+(?:tion|sion|ment|ance|ence)s?\b/gi,
    priority: 4,
  },
  {
    id: 'complex',
    label: 'Complex Word',
    description: "Don't use a $10 word when a $1 word will do.",
    color:
      'bg-[#ff3b30]/12 text-[#c81e1e] dark:bg-[#ff453a]/20 dark:text-[#fca5a5] border-b-2 border-[#ff3b30]/80 dark:border-[#ff453a]/80 rounded-[2px]',
    regex:
      /\b(utilize|facilitate|implement|endeavor|subsequently|accordingly|commence|approximately|ascertain)\b/gi,
    priority: 6,
  },
  {
    id: 'cliche',
    label: 'Cliché',
    description: 'Clichés are tired phrases. Be original.',
    color:
      'bg-[#ff9500]/15 text-[#b45309] dark:bg-[#ff9f0a]/20 dark:text-[#fdba74] border-b-2 border-[#ff9500]/80 dark:border-[#ff9f0a]/80 rounded-[2px]',
    regex:
      /\b(at the end of the day|avoid like the plague|better late than never|bite the bullet|break the ice)\b/gi,
    priority: 8,
  },
];
