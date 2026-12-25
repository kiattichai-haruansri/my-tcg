export type TutorialActionKind =
  | 'MULLIGAN'
  | 'PLAY_CHAR'
  | 'REPLACE_CMD'
  | 'ATTACK_UNIT'
  | 'TRIGGER_ACK'
  | 'PLAY_SKILL_OR_OVERWRITE'
  | 'END_TURN';

export interface TutorialHighlight {
  handCardId?: string;
  mySlotIndex?: number;
  replaceCmdSlot?: number;
  nextPhaseBtn?: boolean;
}

export interface TutorialStep {
  id: string;
  turnHint: number;
  title: string;
  description: string;
  tip?: string;
  expect?: TutorialActionKind;
  freePlay?: boolean;
  requireTurn?: 'P1' | 'P2';
  highlight?: TutorialHighlight;
}

export const TUTORIAL_PRESET = {
  p1HandIds: ['CHAR_01', 'CHAR_03', 'SKL_13', 'SKL_04', 'CMD_02'],
  p2InitialSlot0: {
    characterId: 'CHAR_02',
    commandId: 'CMD_02',
  },
  deckTopCommands: ['CMD_01', 'CMD_TRIG_01'],
} as const;

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'goal-and-start-turn-score',
    turnHint: 1,
    title: '1. เป้าหมาย & นับแต้มต้นเทิร์น',
    description:
      'เก็บแต้มให้ถึงเป้าก่อนคู่แข่ง โดยแต้ม Command ของยูนิตที่ Stand จะนับตอน "ต้นเทิร์นถัดไป" (ก่อน Stand และก่อนติด Command ใหม่) ดังนั้นต้องรักษาบอร์ดให้รอดผ่านเทิร์นศัตรู',
    tip: 'กดถัดไปเพื่อดูเฟสเปลี่ยนมือเริ่มต้น',
  },
  {
    id: 'mulligan-intro',
    turnHint: 1,
    title: '2. Mulligan (มือเริ่มต้น)',
    description:
      'เลือกการ์ดบนมือที่อยากเปลี่ยนแล้วกดยืนยัน หรือกด "เก็บมือเดิม" (ในฉาก Tutorial ควรมีมือตั้งต้นพร้อมใช้แล้ว)',
    tip: 'ถ้าเกมผ่านพ้น Mulligan ไปแล้ว สามารถกด "ข้ามขั้น" ได้ทันที',
    expect: 'MULLIGAN',
    freePlay: true,
  },
  {
    id: 'quota-play-char',
    turnHint: 1,
    title: '3. โควตา & ลง Character',
    description:
      'จำนวนตัวละครบนสนามจำกัดตามเทิร์น (1→2→3) เทียบจุด ATK/WEAK กับตัวตั้งต้นของฝั่งตรงข้าม แล้วคลิกลงช่องที่ไฮไลต์',
    expect: 'PLAY_CHAR',
    requireTurn: 'P1',
    highlight: { handCardId: 'CHAR_01', mySlotIndex: 0 },
  },
  {
    id: 'swap-color-and-penalty',
    turnHint: 1,
    title: '4. SKL_13 สลับธาตุ & SKL_04 คุมแต้ม',
    description:
      'ลองใช้ SKL_13 เพื่อสลับธาตุ/แพ้ทางชั่วคราว (ดู badge SHIFT และคืนค่าตอนเปลี่ยนเทิร์น) หรือใช้ SKL_04 เพื่อลดแต้มต้นเทิร์นหน้าของศัตรู',
    tip: 'ถ้าไม่มีสกิลในมือหรืออยากข้ามไปเปลี่ยน Cmd ก่อน กด "ข้ามขั้น" ได้',
    expect: 'PLAY_SKILL_OR_OVERWRITE',
    freePlay: true,
    requireTurn: 'P1',
    highlight: { handCardId: 'SKL_13' },
  },
  {
    id: 'cmd-and-replace',
    turnHint: 1,
    title: '5. Command & เปลี่ยน Cmd',
    description:
      'Command ติดอยู่กับ Character เพื่อทำแต้ม กด "เปลี่ยน Cmd" เพื่อแลกการ์ดจากมือ หรือกด "ใช้ CMD" ใน MAIN Phase ถ้ามีสกิลที่สั่งใช้ได้',
    expect: 'REPLACE_CMD',
    requireTurn: 'P1',
    highlight: { replaceCmdSlot: 0 },
  },
  {
    id: 'attack-and-bonus-stand',
    turnHint: 1,
    title: '6. ATTACK Phase & ตีหลุด Stand ได้',
    description:
      'เข้า ATTACK แล้วกด "ตี" ที่ยูนิต STAND ของคุณ ถ้าตีชนะทางจน Command ศัตรูหลุด ผู้โจมตีจะ Stand กลับมาได้ (จำกัด 1 ครั้ง/เทิร์น)',
    expect: 'ATTACK_UNIT',
    freePlay: true,
    requireTurn: 'P1',
    highlight: { nextPhaseBtn: true },
  },
  {
    id: 'trigger-timing',
    turnHint: 1,
    title: '7. จังหวะ Trigger',
    description:
      'Trigger บวกแต้มทันที: หากเปิดเจอระหว่างเทิร์นจะตัดจบเทิร์นทันที แต่ถ้าเปิดเจอตอนเริ่มเทิร์น ระบบจะรันให้ครบทุกช่องก่อนแล้วค่อยตัดจบเทิร์น',
    tip: 'ขั้นนี้เน้นดูแบนเนอร์ ไม่ล็อก action — กดถัดไปได้เลย',
    expect: 'TRIGGER_ACK',
    freePlay: true,
  },
  {
    id: 'end-phase-hand-limit',
    turnHint: 2,
    title: '8. End Phase & ส่งเทิร์น',
    description:
      'ตอนจบเทิร์นถ้ามือเกินลิมิตให้เลือกทิ้งให้ครบก่อน แล้วกดจบเทิร์น (แต้ม Command จะไปเด้งตอนต้นเทิร์นถัดไป)',
    expect: 'END_TURN',
    freePlay: true,
    requireTurn: 'P1',
    highlight: { nextPhaseBtn: true },
  },
];