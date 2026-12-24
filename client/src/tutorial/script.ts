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

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'goal-and-decks',
    turnHint: 1,
    title: '1. เป้าหมาย & กองการ์ด',
    description:
      'เก็บแต้ม (Score) ให้ถึงเป้าก่อนคู่แข่ง โดยแยกกอง Main Deck (ตัวละคร/สกิล) กับ Command Deck (คำสั่งเพิ่มแต้ม)',
    tip: 'กดถัดไปเพื่อดูเฟสเปลี่ยนมือเริ่มต้น',
  },
  {
    id: 'mulligan-intro',
    turnHint: 1,
    title: '2. Mulligan (มือเริ่มต้น)',
    description:
      'เลือกการ์ดบนมือที่อยากเปลี่ยนแล้วกดยืนยัน หรือกด "เก็บมือเดิม" หากมือพร้อมแล้ว',
    tip: 'ถ้าเกมผ่านพ้น Mulligan ไปแล้ว สามารถกด "ข้ามขั้น" ได้ทันที',
    expect: 'MULLIGAN',
    freePlay: true,
  },
  {
    id: 'quota-play-char',
    turnHint: 1,
    title: '3. โควตา & ลง Character',
    description:
      'จำนวนตัวละครบนสนามจำกัดตามเทิร์น (1→2→3) เทียบสีที่ตีได้/แพ้ทาง แล้วคลิกลงช่องที่ไฮไลต์',
    expect: 'PLAY_CHAR',
    requireTurn: 'P1',
    highlight: { handCardId: 'CHAR_01', mySlotIndex: 0 },
  },
  {
    id: 'cmd-and-replace',
    turnHint: 1,
    title: '4. Command & เปลี่ยน Cmd',
    description:
      'Command อยู่ใต้ Character เพื่อทำแต้ม กด "เปลี่ยน Cmd" เพื่อแลกการ์ดจากมือมาอัปเกรด (ถ้ามีปุ่มใช้ Cmd กดได้ใน MAIN)',
    expect: 'REPLACE_CMD',
    requireTurn: 'P1',
    highlight: { replaceCmdSlot: 0 },
  },
  {
    id: 'attack-phase',
    turnHint: 1,
    title: '5. ATTACK Phase & โจมตี',
    description:
      'กด Next Phase จนเข้า ATTACK แล้วกด "⚔️ โจมตี" ที่ยูนิต STAND ของคุณ (หลังตีจะกลายเป็น REST)',
    expect: 'ATTACK_UNIT',
    freePlay: true,
    requireTurn: 'P1',
    highlight: { nextPhaseBtn: true },
  },
  {
    id: 'trigger-banner',
    turnHint: 1,
    title: '6. Trigger & เอฟเฟกต์กลางจอ',
    description:
      'เมื่อการ์ดมี Trigger ทำงาน ระบบจะเด้งแบนเนอร์กลางจอให้เห็นว่าจบตอนไหนและเกิดผลอะไร',
    tip: 'ขั้นนี้เน้นดูจังหวะ ไม่ล็อก action — กดถัดไปได้เลย',
    expect: 'TRIGGER_ACK',
    freePlay: true,
  },
  {
    id: 'overwrite-and-skill',
    turnHint: 2,
    title: '7. ลงทับ (Overwrite) & Skill',
    description:
      'ใช้ Skill จากมือเพื่อแก้เกม หรือลง Character ทับช่องเดิมที่ยัง STAND เมื่อโควตา/สถานการณ์บีบ',
    expect: 'PLAY_SKILL_OR_OVERWRITE',
    freePlay: true,
    requireTurn: 'P1',
    highlight: { handCardId: 'SKL_02' },
  },
  {
    id: 'end-phase-hand-limit',
    turnHint: 2,
    title: '8. End Phase & ลิมิตมือ',
    description:
      'ตอนจบเทิร์นถ้าการ์ดบนมือเกินลิมิต ต้องเลือกทิ้งให้ครบก่อน แล้วกดจบเทิร์นเพื่อส่งต่อให้ P2',
    expect: 'END_TURN',
    freePlay: true,
    requireTurn: 'P1',
    highlight: { nextPhaseBtn: true },
  },
];