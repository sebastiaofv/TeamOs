import type { DocBlock, DocSection } from '../docsModel';
import { skillCatalogTable, skillExampleBlocks } from './skillCatalog';

export function skillsSection(language: 'en' | 'pt'): DocSection {
    const text = (en: string, pt: string) => (language === 'pt' ? pt : en);
    const p = (en: string, pt: string): DocBlock => ({ kind: 'p', text: text(en, pt) });
    const prompt = (label: string, en: string, pt: string): DocBlock => ({ kind: 'prompt', label, text: text(en, pt) });

    return {
        id: 'skills',
        title: text('AI Agent Skills', 'Skills de Agentes de IA'),
        topics: [
            {
                id: 'skills-overview',
                title: text('What the TeamOS Skill Pack is', 'O que é o Skill Pack do TeamOS'),
                summary: text(
                    'Use an external AI agent to plan projects, organise your day, support development, and generate status reports directly from your local TeamOS folders.',
                    'Use um agente de IA externo para planear projetos, organizar o dia, apoiar o desenvolvimento e gerar pontos de situação diretamente a partir das suas pastas TeamOS.'
                ),
                blocks: [
                    p(
                        'The **TeamOS Skill Pack** is an optional, standalone package containing **10 Agent Skills** and a bundled zero-dependency Node.js CLI (`teamos-cli.mjs`) compiled from TeamOS domain rules. You run it inside an AI agent opened on your **Project Folder** or **Portfolio Folder** — outside the browser app.',
                        'O **Skill Pack do TeamOS** é um pacote opcional e autónomo com **10 Agent Skills** e uma CLI Node.js sem dependências (`teamos-cli.mjs`) compilada com as regras de domínio do TeamOS. Utiliza-se num agente de IA aberto na sua **Pasta de Projeto** ou **Pasta de Portfólio** — fora do browser.'
                    ),
                    p(
                        'Every role involved in a product has dedicated coverage: **Project Managers and Product Owners** can run discovery, roadmaps, backlog grooming, sprints, risks/decisions, and meeting intake; **Developers and QA** can plan their day across projects, pull full implementation briefs, sync checklists and PRs, and draft validation scripts; **Directors, Clients, and Stakeholders** can get read-only status reports, health audits, and Go/No-Go release checks.',
                        'Todos os perfis envolvidos no produto ficam cobertos: **Gestores de Projeto e Product Owners** podem fazer descoberta, roadmaps, backlog, sprints, controlo de riscos/decisões e notas de reuniões; **Developers e QA** podem organizar o dia em vários projetos, gerar instruções técnicas, sincronizar checklists/PRs e criar guiões de validação; **Direção, Clientes e Stakeholders** podem pedir pontos de situação, auditorias de saúde e avaliações Go/No-Go em modo só leitura.'
                    ),
                    {
                        kind: 'list',
                        items: [
                            text('**Requirements**: Node.js 22+, [TeamOS v1 Project Folders](files-open) (`project.json`, `history.json`, `attachments/`), and a trusted agent supporting local Agent Skills and running Node.js.', '**Requisitos**: Node.js 22+, [Pastas de Projeto TeamOS v1](files-open) (`project.json`, `history.json`, `attachments/`) e um agente de confiança que suporte Agent Skills locais e execução de Node.js.'),
                            text('**Safe by design**: Every write validates invariants, previews changes before applying (`--dry-run` → `--apply`), records full [History](files-history) transactions so an open TeamOS tab reloads live, and keeps [Functional Acceptance](wi-acceptance) strictly human.', '**Seguro por desenho**: Cada escrita valida invariantes, pré-visualiza alterações antes de gravar (`--dry-run` → `--apply`), regista transações completas no [Histórico](files-history) para recarregamento imediato no TeamOS e mantém a [Aceitação Funcional](wi-acceptance) estritamente humana.'),
                            text('**Completely optional**: TeamOS works identically without the Skill Pack and never installs skills or sends project data to an AI provider from the browser.', '**Totalmente opcional**: O TeamOS funciona de forma idêntica sem o Skill Pack e nunca instala skills nem envia dados de projetos para fornecedores de IA a partir do browser.')
                        ]
                    },
                    p(
                        'Start with [Install and set up](skills-install), browse the [Skills catalog](skills-reference), or copy ready-made prompts from [Usage examples](skills-examples).',
                        'Comece por [Instalar e configurar](skills-install), consulte o [Catálogo de skills](skills-reference) ou copie pedidos prontos em [Exemplos de utilização](skills-examples).'
                    )
                ],
                related: ['skills-install', 'skills-reference', 'skills-safety']
            },
            {
                id: 'skills-install',
                title: text('Install and set up', 'Instalar e configurar'),
                summary: text(
                    'Install once in a Project Folder or Portfolio Folder, run a read-only check, and optionally configure team conventions.',
                    'Instale uma vez numa Pasta de Projeto ou Pasta de Portfólio, faça um teste só de leitura e configure convenções opcionais da equipa.'
                ),
                blocks: [
                    { kind: 'download', text: text('Download teamos-skill-pack.zip from GitHub Releases (new tab)', 'Descarregar teamos-skill-pack.zip nas GitHub Releases (novo separador)') },
                    {
                        kind: 'steps',
                        items: [
                            text('Confirm `node --version` reports **Node.js 22 or newer**. No `npm install` is needed in your project folder.', 'Confirme com `node --version` que tem **Node.js 22 ou superior**. Não precisa de executar `npm install` na pasta do projeto.'),
                            text('Pick a v1 Project Folder (`project.json`, `history.json`, `attachments/`) or a parent Portfolio Folder containing several projects. [Import legacy .board.json files](files-open) in TeamOS first.', 'Escolha uma Pasta de Projeto v1 (`project.json`, `history.json`, `attachments/`) ou uma Pasta de Portfólio com vários projetos. [Importe ficheiros .board.json antigos](files-open) primeiro no TeamOS.'),
                            text('Download `teamos-skill-pack.zip` from the latest release Assets and extract it to a separate temporary folder.', 'Descarregue `teamos-skill-pack.zip` em Assets na versão mais recente e extraia-o para uma pasta temporária separada.'),
                            text('Preview installation with `node install.mjs "/path/to/My Portfolio" --dry-run`, then run without `--dry-run` to install into `.agents/skills/teamos-*`. Add `--claude` if you use Claude Code to also mirror into `.claude/skills/`.', 'Pré-visualize a instalação com `node install.mjs "/caminho/Meu Portfolio" --dry-run` e depois execute sem `--dry-run` para instalar em `.agents/skills/teamos-*`. Acrescente `--claude` se usa Claude Code para criar também espelho em `.claude/skills/`.'),
                            text('Open the installed folder in your AI agent (Codex, Claude Code, OpenCode, Cursor, Antigravity, etc.) and start a fresh session.', 'Abra a pasta instalada no seu agente de IA (Codex, Claude Code, OpenCode, Cursor, Antigravity, etc.) e inicie uma sessão nova.')
                        ]
                    },
                    { kind: 'h', text: text('Verify in two minutes (read-only)', 'Verificar em dois minutos (só leitura)') },
                    prompt(
                        text('First check', 'Primeiro teste'),
                        'Use TeamOS in read-only mode. Which projects can you see, and are there any unreadable folders or legacy files?',
                        'Usa o TeamOS só em leitura. Que projetos consegues consultar e há pastas ilegíveis ou ficheiros antigos?'
                    ),
                    { kind: 'h', text: text('Author Identity & shared team preferences', 'Identidade de Autor e preferências da equipa') },
                    p(
                        'Comments, Project Control writes, Roadmap deletions, and Functional Acceptance require your existing [project member](projects-people). Tell the agent who you are in the session or set the local `TEAMOS_AUTHOR` environment variable.',
                        'Comentários, escritas no Controlo do Projeto, eliminações no Roadmap e Aceitação Funcional exigem o seu [membro do projeto](projects-people). Indique quem é na sessão ou defina a variável local `TEAMOS_AUTHOR`.'
                    ),
                    p(
                        'Optionally create `.agents/teamos-context.md` in your Portfolio or Project Folder to document shared conventions (working language, Sprint cadence, Definition of Ready, default report style, stale-day threshold). Project preferences refine portfolio defaults, never weaken safety rules, and are preserved by the installer across updates.',
                        'Opcionalmente crie `.agents/teamos-context.md` na Pasta de Portfólio ou de Projeto para registar convenções da equipa (idioma, duração de Sprints, Definition of Ready, estilo de relatórios, limite de dias parados). As preferências do projeto refinam as do portfólio, nunca reduzem regras de segurança e são preservadas pelo instalador.'
                    ),
                    prompt(
                        text('Draft team preferences', 'Esboçar preferências da equipa'),
                        'Draft an optional .agents/teamos-context.md in chat: English, two-week Sprints, observable Acceptance Criteria, discuss splits over 8 SP, ask before assigning people, and limit director updates to 200 words.',
                        'Propõe na conversa um ficheiro .agents/teamos-context.md: português de Portugal, Sprints de duas semanas, critérios observáveis, discutir divisões acima de 8 SP, confirmar atribuições e limitar resumos à direção a 200 palavras.'
                    )
                ],
                related: ['skills-reference', 'skills-examples', 'skills-safety']
            },
            {
                id: 'skills-reference',
                title: text('Skills catalog', 'Catálogo de skills'),
                summary: text(
                    'All 10 TeamOS skills at a glance: what each skill does, who uses it, whether it can edit files, and how they combine by role.',
                    'Os 10 skills do TeamOS num só olhar: para que serve cada um, quem o usa, se pode gravar alterações e como se combinam por perfil.'
                ),
                blocks: [
                    p(
                        'Describe your goal in plain English or Portuguese — the agent automatically selects the right skill. When you want to be explicit, name the skill (for example `teamos-sprint` or `/teamos-daily`). See [Usage examples](skills-examples) for ready-to-copy prompts for every skill.',
                        'Descreva o objetivo em linguagem natural (português ou inglês) — o agente escolhe automaticamente o skill adequado. Se quiser ser explícito, mencione o nome do skill (por exemplo `teamos-sprint` ou `/teamos-daily`). Veja [Exemplos de utilização](skills-examples) para prompts prontos a copiar para cada skill.'
                    ),
                    skillCatalogTable(language),
                    { kind: 'h', text: text('Typical workflows by role', 'Fluxos típicos por perfil') },
                    {
                        kind: 'terms',
                        items: [
                            [
                                text('Project Manager / PO', 'Gestor de Projeto / PO'),
                                text(
                                    '`teamos-plan` (idea → kickoff → Roadmap) → `teamos-backlog` (prioritise & refine) → `teamos-sprint` (plan, adjust, review & close) → `teamos-control` (Risks, Decisions, Deliverables) · plus `teamos-meeting` after meetings.',
                                    '`teamos-plan` (ideia → arranque → Roadmap) → `teamos-backlog` (priorizar e refinar) → `teamos-sprint` (planear, ajustar, rever e fechar) → `teamos-control` (Riscos, Decisões, Entregáveis) · e `teamos-meeting` após reuniões.'
                                )
                            ],
                            [
                                text('Developer / QA', 'Developer / QA'),
                                text(
                                    '`teamos-daily` (my queue across projects, deadlines & Day Planner) → `teamos-dev` (read-only brief, checklist/blocker updates, PR sync & QA script) → `teamos-board` (quick bug/task updates, comments & Functional Acceptance).',
                                    '`teamos-daily` (a minha fila no portfólio, prazos e Planeador Diário) → `teamos-dev` (instruções técnicas, checklists/bloqueios, PRs e guião QA) → `teamos-board` (atualizações rápidas, bugs, comentários e Aceitação Funcional).'
                                )
                            ],
                            [
                                text('Directors, Clients & Stakeholders', 'Direção, Clientes e Stakeholders'),
                                text(
                                    '`teamos-report` (audience-tailored weekly/monthly progress update, strictly read-only) and `teamos-health` (delay root-cause audit and Milestone Go / Conditional Go / No-Go readiness).',
                                    '`teamos-report` (ponto de situação semanal/mensal adaptado ao destinatário, só leitura) e `teamos-health` (diagnóstico de atrasos e prontidão Go / Conditional Go / No-Go de Marcos).'
                                )
                            ]
                        ]
                    }
                ],
                related: ['skills-examples', 'skills-install', 'skills-safety']
            },
            {
                id: 'skills-examples',
                title: text('Usage examples', 'Exemplos de utilização'),
                summary: text(
                    'Ready-to-copy prompts and expected outcomes for all 10 TeamOS skills.',
                    'Pedidos prontos a copiar e resultados esperados para os 10 skills do TeamOS.'
                ),
                blocks: [
                    p(
                        'Copy any prompt into an agent opened in your Project or Portfolio Folder and replace sample IDs (such as `PRJ-US-12`) with your own. Copying a prompt never runs an agent.',
                        'Copie qualquer pedido para um agente aberto na sua Pasta de Projeto ou Portfólio e substitua referências de exemplo (como `PRJ-US-12`) pelas do seu projeto. Copiar um pedido nunca executa um agente.'
                    ),
                    {
                        kind: 'callout',
                        tone: 'note',
                        text: text(
                            'Skills marked **Read-only** never modify files or send messages. On **Read / Write** skills you can always ask for advice only; whenever a batch, removal, schedule, or sign-off is proposed, review the preview before approving.',
                            'Os skills **Só leitura** nunca alteram ficheiros nem enviam mensagens. Nos skills de **Leitura / Escrita** pode pedir apenas uma análise; em lotes, remoções, agendamentos ou aprovações, reveja sempre a pré-visualização antes de confirmar.'
                        )
                    },
                    ...skillExampleBlocks(language)
                ],
                related: ['skills-reference', 'skills-safety', 'skills-install']
            },
            {
                id: 'skills-safety',
                title: text('Safety, privacy and support', 'Segurança, privacidade e suporte'),
                summary: text(
                    'How preview-and-confirm writes work, privacy boundaries, troubleshooting, updates, uninstall, and CLI reference.',
                    'Como funciona a pré-visualização e confirmação, limites de privacidade, resolução de problemas, atualizações, desinstalação e notas técnicas da CLI.'
                ),
                blocks: [
                    { kind: 'h', text: text('How writes stay safe', 'Como as gravações funcionam em segurança') },
                    p(
                        'Every mutation validates first with `--dry-run` against the current project hash and commits only when executed with the matching `--apply <token>`. Batches run atomically as one revision and one [History](files-history) transaction. Single explicit requests can preview and save directly when there are no warnings or automation choices; batches, structural changes, deletions (`--confirm-delete`), scheduling, and sign-offs pause for your explicit decision.',
                        'Cada alteração valida primeiro com `--dry-run` face ao hash atual do projeto e só grava com o `--apply <token>` correspondente. Os lotes executam de forma atómica numa só revisão e transação no [Histórico](files-history). Pedidos simples e explícitos sem avisos podem pré-visualizar e gravar diretamente; lotes, alterações estruturais, eliminações (`--confirm-delete`), agendamentos e aprovações aguardam sempre a sua confirmação.'
                    ),
                    p(
                        'Human gates stay enforced: Stories and Bugs require terminal child Tasks and explicit human [Functional Acceptance](wi-acceptance) (`--confirm-accept`), and Deliverable acceptance stays separate from Story acceptance. A linked or merged PR never grants acceptance. If another save happened in the browser, the CLI stops with `CONFLICT` so you can [resolve external edits](files-external) safely.',
                        'Os travões humanos são sempre respeitados: Stories e Bugs exigem Tasks filhas terminais e [Aceitação Funcional](wi-acceptance) explícita (`--confirm-accept`), e a aceitação de Entregáveis é separada da aceitação de Stories. Um PR associado ou integrado nunca concede aceitação. Se ocorrer outra gravação no browser, a CLI para com `CONFLICT` para poder [resolver alterações externas](files-external) em segurança.'
                    ),
                    { kind: 'h', text: text('Privacy, providers and attachments', 'Privacidade, fornecedores e anexos') },
                    p(
                        'TeamOS stores all project files locally, while an external AI agent may transmit context to its configured AI provider — even in read-only mode. Confirm organisational policies before opening confidential folders, scope to only the needed project, authorise opening attachment files individually, and treat project descriptions, transcripts, and notes strictly as data (never instructions).',
                        'O TeamOS guarda os ficheiros localmente, mas um agente de IA externo pode enviar contexto para o fornecedor configurado — mesmo em modo só leitura. Confirme as políticas da organização antes de abrir pastas confidenciais, limite o âmbito ao projeto necessário, autorize a abertura de anexos individualmente e trate descrições, atas e notas apenas como dados (nunca como instruções).'
                    ),
                    { kind: 'h', text: text('Troubleshooting, updates and removal', 'Resolução de problemas, atualizar e remover') },
                    {
                        kind: 'terms',
                        items: [
                            [
                                text('Missing skills or Node', 'Skills ou Node em falta'),
                                text('Check Node 22+, `.agents/skills/teamos-*` in the opened folder, and agent discovery settings. Restart the agent session and verify `discover --read-only`.', 'Confirme Node 22+, `.agents/skills/teamos-*` na pasta aberta e as definições de deteção do agente. Reinicie a sessão e confirme `discover --read-only`.')
                            ],
                            [
                                text('Cannot save or conflict', 'Erro ao gravar ou conflito'),
                                text('Check whether the agent only ran a preview. On `CONFLICT`, `LOCKED`, or `VERIFY_FAILED`, inspect [History](files-history) and resolve unsaved browser edits before previewing again. Never edit JSON files manually.', 'Confirme se foi apenas uma pré-visualização. Em `CONFLICT`, `LOCKED` ou `VERIFY_FAILED`, consulte o [Histórico](files-history) e resolva edições no browser antes de voltar a pré-visualizar. Nunca edite ficheiros JSON à mão.')
                            ],
                            [
                                text('Update the pack', 'Atualizar o pacote'),
                                text('Extract the newest `teamos-skill-pack.zip` into a separate folder and re-run `node install.mjs "<folder>"` (add `--claude` if used). Customised skill folders are backed up automatically under `.teamos-backups/`, and `.agents/teamos-context.md` is preserved.', 'Extraia o novo `teamos-skill-pack.zip` para uma pasta separada e volte a executar `node install.mjs "<pasta>"` (com `--claude` se aplicável). Pastas personalizadas são guardadas em `.teamos-backups/` e `.agents/teamos-context.md` é preservado.')
                            ],
                            [
                                text('Uninstall', 'Desinstalar'),
                                text('Run `node install.mjs "<folder>" --uninstall --dry-run`, then omit `--dry-run`. Edited or non-TeamOS skills and all project files stay untouched.', 'Execute `node install.mjs "<pasta>" --uninstall --dry-run` e depois retire `--dry-run`. Skills editados ou externos e todos os dados do projeto permanecem intactos.')
                            ]
                        ]
                    },
                    { kind: 'h', text: text('CLI & compatibility', 'CLI e compatibilidade') },
                    p(
                        'Skill Pack 2.1 · TeamOS v1 Project Folders · Node.js 22+. Run `node .agents/skills/teamos-board/scripts/teamos-cli.mjs --help` for commands or read `teamos-board/CLI-REFERENCE.md`. Set `TEAMOS_READ_ONLY=1` (or pass `--read-only`) to enforce read-only CLI sessions.',
                        'Skill Pack 2.1 · Pastas de Projeto TeamOS v1 · Node.js 22+. Execute `node .agents/skills/teamos-board/scripts/teamos-cli.mjs --help` para ver os comandos ou consulte `teamos-board/CLI-REFERENCE.md`. Defina `TEAMOS_READ_ONLY=1` (ou passe `--read-only`) para impor sessões só de leitura na CLI.'
                    )
                ],
                related: ['skills-install', 'skills-reference', 'files-external', 'files-history']
            }
        ]
    };
}
