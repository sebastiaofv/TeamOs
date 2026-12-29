import { useCallback, useRef } from 'react';
import { showConfirm } from '@/app/overlays/appMessages';
import { translateCurrent } from '@/shared/i18n';

/**
 * Intercepts dialog dismissal when the form draft has unsaved changes.
 * Clean dialogs close immediately without friction; dirty dialogs ask once
 * with an explicit choice to keep editing or discard changes.
 */
export function useUnsavedDraftGuard(isDirty: () => boolean, onClose: () => void) {
    const confirmingRef = useRef(false);

    return useCallback(() => {
        if (!isDirty()) {
            onClose();
            return;
        }
        if (confirmingRef.current) return;
        confirmingRef.current = true;
        void showConfirm(translateCurrent('editor.unsavedChangesText'), {
            title: translateCurrent('editor.unsavedChangesTitle'),
            cancelLabel: translateCurrent('editor.keepEditing'),
            confirmLabel: translateCurrent('editor.discardChanges'),
            danger: true
        }).then((confirmed) => {
            confirmingRef.current = false;
            if (confirmed) onClose();
        });
    }, [isDirty, onClose]);
}
