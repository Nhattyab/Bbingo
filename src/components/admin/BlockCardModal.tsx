import React, { useState } from 'react';
import { AlertOctagon } from 'lucide-react';
import { Button, Dialog, DialogBody, DialogFooter, Textarea } from '../ui';

interface BlockCardModalProps {
  cardId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onConfirmBlock: (cardId: string, reason: string) => void;
}

export function BlockCardModal({
  cardId,
  isOpen,
  onClose,
  onConfirmBlock,
}: BlockCardModalProps) {
  const [reason, setReason] = useState('Invalid claims / administrative restriction');

  if (!isOpen || !cardId) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirmBlock(cardId, reason);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title="Block Bingo Card"
      subtitle={`Card #${cardId}`}
      headerIcon={<AlertOctagon className="w-4 h-4 text-[#dc2626]" />}
    >
      <form onSubmit={handleSubmit}>
        <DialogBody className="text-xs">
          <div className="p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b] leading-relaxed">
            Are you sure you want to block card{' '}
            <strong className="font-mono text-[#171717]">#{cardId}</strong>? Blocked cards cannot
            claim Bingo or win prize pools in this game.
          </div>

          <Textarea
            label="Reason for Blocking"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            required
          />
        </DialogBody>

        <DialogFooter>
          <Button variant="neutral" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" size="sm">
            Confirm Block
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
