import React from 'react';
import { BookOpen } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { Button, Dialog, DialogBody } from './ui';

interface GameRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GameRulesModal: React.FC<GameRulesModalProps> = ({ isOpen, onClose }) => {
  const { language, t } = useLanguage();

  const rules =
    language === 'am'
      ? [
          {
            num: '1',
            title: 'የካርድ ምዝገባ',
            body: 'ጨዋታው ከመጀመሩ በፊት እያንዳንዱ ካርድ በግልጽ መመዝገብ አለበት። ያልተመዘገቡ ካርዶች ቢንጎ ለመጠየቅ አይችሉም።',
          },
          {
            num: '2',
            title: 'ቁጥር መጥራት እና ምልክት ማድረግ',
            body: 'አስተናጋጁ የሚጠራቸው ቁጥሮች በራስ-ሰር አይሞሉም፤ የተጠሩትን ቁጥሮች በካርድዎ ላይ መንካት አለብዎት። ራስ-ሰር ምልክት (Auto Daub) ከነቃ በአንድ ካርድ ላይ ሲነኩ በሌሎቹም ይሞላል።',
          },
          {
            num: '3',
            title: 'የ15 ሰከንድ የአሸናፊነት ጥያቄ መስኮት',
            body: 'የመጀመሪያው ትክክለኛ የቢንጎ ጥያቄ ሲረጋገጥ የ15 ሰከንድ መስኮት ይከፈታል። ሌሎች ትክክለኛ አሸናፊ ካርዶች ያላቸው ተጫዋቾች በዚህ ጊዜ ውስጥ መጠየቅ ይችላሉ።',
          },
          {
            num: '4',
            title: 'በተሳሳተ ጥያቄ ካርድ መታገድ',
            body: 'ትክክለኛ ያልሆነ የቢንጎ ጥያቄ ማቅረብ ካርዱን ከዚያ ጨዋታ ያግደዋል። ሁሉም ማረጋገጫዎች በሰርቨር ላይ ይከናወናሉ።',
            danger: true,
          },
        ]
      : [
          {
            num: '1',
            title: 'Card Registration',
            body: 'Every card must be explicitly registered prior to the start of the tournament. Unregistered cards cannot be used to claim Bingo.',
          },
          {
            num: '2',
            title: 'Manual Marking & Number Calling',
            body: 'Numbers called by the host do not automatically mark your cards. You must manually daub called numbers. When Auto Daub is enabled in Settings, daubing a called number on one card synchronizes that number across your other matching cards.',
          },
          {
            num: '3',
            title: '15-Second Winner Claim Window',
            body: 'When the first valid Bingo claim is verified, a 15-second claim window opens. Any other players with valid winning cards can submit their claim within this window to share the victory.',
          },
          {
            num: '4',
            title: 'Card Blocking on False Claims',
            body: 'Submitting an invalid claim blocks the claiming card from winning in that game session. All validations are authoritative on the server.',
            danger: true,
          },
        ];

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      title={language === 'am' ? 'ይፋዊ የውድድር ደንቦች' : 'Official Tournament Rules'}
      subtitle={
        language === 'am'
          ? 'የ10:20 ቢንጎ ሻምፒዮና መመሪያዎች'
          : '10:20 BINGO Championship Regulations'
      }
      headerIcon={<BookOpen className="w-4 h-4" />}
      footer={
        <Button variant="primary" size="sm" fullWidth onClick={onClose}>
          {t.close}
        </Button>
      }
    >
      <DialogBody className="space-y-4">
        {rules.map((rule) => (
          <section key={rule.num} className="space-y-1.5">
            <h4 className="font-display font-bold text-[#0F172A] text-xs sm:text-sm flex items-center gap-2">
              <span
                className={`w-5 h-5 rounded-md font-mono font-bold flex items-center justify-center text-[11px] shrink-0 ${
                  rule.danger
                    ? 'bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]'
                    : 'bg-[#eff6ff] text-[#172554] border border-[#bfdbfe]'
                }`}
              >
                {rule.num}
              </span>
              <span>{rule.title}</span>
            </h4>
            <p className="text-[#475569] text-xs leading-relaxed pl-7">{rule.body}</p>
          </section>
        ))}
      </DialogBody>
    </Dialog>
  );
};
