import React, { useRef } from 'react';
import { Award, Printer, ShieldCheck } from 'lucide-react';
import { Winner } from '../../types/bingo';
import { Button, Dialog, DialogBody } from '../ui';

interface CertificateExportModalProps {
  winner: Winner | null;
  isOpen: boolean;
  onClose: () => void;
}

export function CertificateExportModal({
  winner,
  isOpen,
  onClose,
}: CertificateExportModalProps) {
  const certRef = useRef<HTMLDivElement>(null);

  if (!isOpen || !winner) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title="Official Championship Winner Certificate"
      subtitle={`Card #${winner.cardId} · ${winner.displayName}`}
      headerIcon={<Award className="w-4 h-4" />}
      footer={
        <>
          <Button variant="neutral" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handlePrint}
            leftIcon={<Printer className="w-4 h-4" />}
          >
            Print Certificate
          </Button>
        </>
      }
    >
      <DialogBody>
        {/* Certificate Preview Frame */}
        <div
          ref={certRef}
          className="border-4 border-double border-[#8a6e0b] p-6 sm:p-8 text-center bg-[#faf6e8]/55 rounded-xl"
        >
          <div className="font-display tracking-[0.2em] text-[11px] font-bold text-[#8a6e0b] uppercase mb-2">
            10:20 Bingo Championship
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#171717] font-serif mb-4">
            Certificate of Victory
          </h1>
          <p className="text-xs text-[#525250] mb-2">This is proudly presented to</p>
          <div className="text-2xl font-bold text-[#171717] border-b-2 border-[#e5d8a7] pb-2 mb-4 mx-4 sm:mx-10 font-serif">
            {winner.displayName}
          </div>
          <p className="text-xs sm:text-sm text-[#525250] max-w-md mx-auto leading-relaxed mb-6">
            for successfully achieving an authenticated{' '}
            <strong className="uppercase text-[#171717]">
              {winner.winningPattern.replace(/_/g, ' ')}
            </strong>{' '}
            on Card <span className="font-mono font-bold text-[#8a6e0b]">#{winner.cardId}</span> and
            claiming the championship prize of{' '}
            <strong className="font-mono tabular-nums text-[#15803d]">
              ${winner.prizeAmount.toFixed(2)}
            </strong>
            .
          </p>

          <div className="flex items-center justify-between gap-4 pt-5 border-t border-[#e5d8a7] text-left text-[11px] text-[#525250]">
            <div>
              <span className="block font-display font-bold text-[#171717]">Date Verified</span>
              <span className="font-mono tabular-nums">
                {new Date(winner.confirmedAt).toLocaleDateString()}
              </span>
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-[#8a6e0b] bg-white text-[#8a6e0b] font-display font-bold text-[10px] uppercase tracking-wider shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Verified</span>
            </div>

            <div className="text-right">
              <span className="block font-display font-bold text-[#171717]">Championship Host</span>
              <span>Official Host Verification</span>
            </div>
          </div>
        </div>
      </DialogBody>
    </Dialog>
  );
}
