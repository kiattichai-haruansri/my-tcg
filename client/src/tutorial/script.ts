export type TutorialActionKind =
    | 'PLAY_CHAR'
    | 'REPLACE_CMD'
    | 'PLAY_SKILL'
    | 'ATTACK_UNIT'
    | 'END_TURN';

export interface TutorialHighlight {
    /** เช่น 'CHAR_01' หรือ 'SKL_02' */
    handCardId?: string;
    /** ช่องที่อยากให้เรืองแสงฝั่งเรา (0, 1, 2) */
    mySlotIndex?: number;
    /** ไฮไลต์ปุ่มเปลี่ยน Command */
    replaceCmdSlot?: number;
    /** ไฮไลต์ปุ่ม Next Phase / จบเทิร์น */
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
        id: 'board-intro',
        turnHint: 1,
        title: 'โครงสร้างบอร์ดและเป้าหมาย',
        description:
            'เป้าหมายคือเก็บแต้มให้ครบตามกำหนด แต่ละเลนมี Character ทับบน Command และแยกกอง Main Deck กับ Command Deck',
        tip: 'ขั้นนี้ไม่มี action บังคับ กดถัดไปเพื่อเริ่มเทิร์น 1',
    },
    {
        id: 't1-play-char',
        turnHint: 1,
        title: 'T1 · ลง Character ช่องแรก',
        description:
            'เลือก Character จากมือแล้วคลิกช่องว่างบนสนามฝั่งคุณ (เทียบสีที่ตีได้และแพ้ทางกับฝั่งตรงข้าม)',
        expect: 'PLAY_CHAR',
        requireTurn: 'P1',
        highlight: { handCardId: 'CHAR_01', mySlotIndex: 0 }
    },
    {
        id: 't1-replace-cmd',
        turnHint: 1,
        title: 'T1 · เปลี่ยน Command',
        description:
            'กดปุ่มเปลี่ยน Command ใต้ช่องตัวละคร แล้วเลือกทิ้งการ์ดจากมือ 1 ใบเพื่อแทนที่ Command',
        expect: 'REPLACE_CMD',
        requireTurn: 'P1',
        highlight: { replaceCmdSlot: 0 }
    },
    {
        id: 't1-play-skill',
        turnHint: 1,
        title: 'T1 · ใช้ Skill แก้เกม',
        description:
            'กดการ์ด Skill จากมือแล้วยืนยันใน Modal หากมีหน้าต่างเลือกเป้าให้เลือกให้เสร็จ',
        expect: 'PLAY_SKILL',
        requireTurn: 'P1',
        highlight: { handCardId: 'SKL_02' }
    },
    {
        id: 't1-end-turn',
        turnHint: 1,
        title: 'T1 · จบเทิร์น (รอ P2 Auto)',
        description:
            'กด Next Phase จนถึงจบเทิร์น ระบบจะให้ P2 ลงตัวละครเพิ่มและวนกลับมาเป็นเทิร์น 2 ของคุณ',
        expect: 'END_TURN',
        requireTurn: 'P1',
        highlight: { nextPhaseBtn: true }
    },
    {
        id: 't2-attack-or-setup',
        turnHint: 2,
        title: 'T2 · จัดบอร์ดและสั่งโจมตี',
        description:
            'เทิร์นนี้คุณลง Character หรือปรับ Command เพิ่มได้อิสระ เมื่อพร้อมแล้วลองสั่งโจมตี 1 ครั้งเพื่อปลดล็อกขั้นถัดไป',
        tip: 'กดโจมตีที่ยูนิตฝั่งคุณ (สถานะ Stand) เพื่อไปต่อ',
        expect: 'ATTACK_UNIT',
        freePlay: true, // ลงการ์ด / ใช้สกิล / เปลี่ยน Cmd ได้หมด ไม่โดนบล็อก
        requireTurn: 'P1',
    },
    {
        id: 't2-end-turn',
        turnHint: 2,
        title: 'T2 · จบเทิร์นเข้าสู่ T3',
        description:
            'กด Next Phase จนจบเทิร์น 2 เพื่อให้ P2 เดินต่ออีก 1 รอบ',
        expect: 'END_TURN',
        requireTurn: 'P1',
    },
    {
        id: 't3-finish-play',
        turnHint: 3,
        title: 'T3 · เล่นอิสระและจบบทเรียน',
        description:
            'ในเทิร์น 3 คุณสามารถลงตัวละคร เปลี่ยน Command ใช้ Skill และโจมตีได้อิสระ กดจบเทิร์นเมื่อพร้อมเพื่อจบบทเรียน',
        expect: 'END_TURN',
        freePlay: true, // ไม่โดนบังคับจบเทิร์นทันที
        requireTurn: 'P1',
    },
];