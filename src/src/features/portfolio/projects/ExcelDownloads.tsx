import { useState } from 'react';
import type { BoardData } from '@/domain/types';
import { textFor } from '@/domain/excel/schema';
import { useSubmission } from '@/shared/hooks/useSubmission';
import { useI18n } from '@/shared/i18n';
import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';

export function ExcelDownloads({ data }: { data?: BoardData }) {
    const pt = useI18n().language === 'pt';
    const t = textFor(pt);
    const { run, busy } = useSubmission();
    const [error, setError] = useState(false);
    function download(board?: BoardData, example = false) {
        void run(async () => {
            setError(false);
            try {
                const { downloadWorkbook } = await import('@/infrastructure/browser/excelWorkbook');
                await downloadWorkbook(board, example, pt);
            } catch { setError(true); }
        });
    }
    return <div className="excel-downloads" aria-busy={busy}>
        {data && <button className="btn" disabled={busy} onClick={() => download(data)}><WorkspaceIcon name="export" />{t('Project template', 'Modelo do projeto')}</button>}
        <button className="btn" disabled={busy} onClick={() => download()}><WorkspaceIcon name="export" />{t('Blank template', 'Modelo vazio')}</button>
        <button className="btn" disabled={busy} onClick={() => download(undefined, true)}><WorkspaceIcon name="export" />{t('Example workbook', 'Excel de exemplo')}</button>
        {error && <span role="alert">{t('Download failed. Try again.', 'Falha ao descarregar. Tente novamente.')}</span>}
    </div>;
}
