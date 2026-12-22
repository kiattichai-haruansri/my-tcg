export interface TutorialStep {
  id: string;
  title: string;
  description: string;
  tip?: string;
  target?: string; // เผื่อรอบ 3 ใช้ผูกกับ data-tutorial="..."
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'board',
    title: 'โครงสร้างบอร์ดและเป้าหมาย',
    description:
      'เป้าหมายของเกมคือเก็บแต้มให้ครบตามกำหนด แต่ละเลนจะมีช่องวาง Character ทับอยู่บน Command และแยกกองจั่วเป็น Main Deck กับ Command Deck',
    tip: 'ดูแต้มและจำนวนการ์ดบนมือได้จากแถบสถานะฝั่งของตัวเอง',
    target: 'board',
  },
  {
    id: 'play-char-color',
    title: 'การลง Character และความได้เปรียบสี',
    description:
      'เลือก Character จากมือลงช่องว่างบนสนาม แต่ละใบจะมีสีที่ "ตีได้" (ชนะทาง) และสีที่ "แพ้ทาง" ใช้เทียบกับตัวละครฝั่งตรงข้ามก่อนเลือกเลนวาง',
    tip: 'ดูป้ายสีบนการ์ดในมือเทียบกับบนกระดานก่อนลงเสมอ',
    target: 'hand',
  },
  {
    id: 'stand-rest',
    title: 'สถานะ Stand และ Rest',
    description:
      'Character ลงสนามในสถานะ Stand (พร้อมใช้งาน) และจะเปลี่ยนเป็น Rest เมื่อใช้ความสามารถหรือถูกเอฟเฟกต์สั่ง Rest',
    tip: 'บางใบอย่าง Char Rest Scorer จะให้แต้มตอนจบเทิร์นเมื่ออยู่ในสถานะ Rest',
    target: 'slot-rest',
  },
  {
    id: 'command-points',
    title: 'ระบบ Command และแต้ม',
    description:
      'Command วางอยู่ใต้ Character และเป็นแหล่งทำแต้มหลัก (+2 หรือ +3 แต้มตามเงื่อนไข) คุณสามารถกด "เปลี่ยน Cmd" เพื่อแลกการ์ดในมือมาแทนที่ Command ช่องนั้นได้',
    tip: 'บาง Command อย่าง Scry Top จะให้ดูใบบนสุดของ Command Deck เพื่อวางแผนเทิร์นถัดไป',
    target: 'command',
  },
  {
    id: 'skills',
    title: 'การใช้ Skill และการเลือกเป้าหมาย',
    description:
      'การ์ด Skill ใช้จากมือโดยจ่าย Cost ตามที่ระบุ เมื่อกดจะมีหน้าต่างยืนยันความสามารถ ถ้าสกิลต้องเลือกช่องหรือการ์ด ระบบจะเด้ง Modal ให้เลือกเป้าหมาย',
    tip: 'สกิลแนวสลับตำแหน่งหรือทำลายอย่าง Swap Position / Sacrifice & Snipe ใช้พลิกเกมในเลนสำคัญได้',
    target: 'hand-skill',
  },
  {
    id: 'turn-loop',
    title: 'ลูปการเล่นใน 1 เทิร์น',
    description:
      'ลำดับคร่าวๆ คือ: ลง Character → ใช้ Skill หรือปรับ Command → Rest เพื่อ Trigger ความสามารถ/เก็บแต้ม → กดจบเทิร์นให้ฝ่ายตรงข้ามเล่นต่อ',
    tip: 'พร้อมแล้วลองกดปิด Tutorial เพื่อเล่นจริงได้เลย',
    target: 'end-turn',
  },
];