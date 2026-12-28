import type { DocBlock } from '../docsModel';
import { SKILL_SLUGS } from '../docsTopics';

type SkillSlug = typeof SKILL_SLUGS[number];

type SkillCopy = {
    title: string;
    roles: string;
    summary: string;
    startPrompt: string;
    advancedPrompt: string;
    outcome: string;
};

type SkillEntry = {
    readOnly?: boolean;
    en: SkillCopy;
    pt: SkillCopy;
};

const CATALOG: Record<SkillSlug, SkillEntry> = {
    board: {
        en: {
            title: 'Everyday board operations',
            roles: 'Everyone',
            summary: 'Search, capture (with duplicate checks), update, move, block, link, comment, run QA Functional Acceptance, and manage project members or tags.',
            startPrompt: 'Which open workitems are blocked across this project and why?',
            advancedPrompt: 'Search for an existing Safari dialog clipping Bug. Show possible duplicates before proposing whether to comment or create a new Bug.',
            outcome: 'Verifies live states, members, and tags first; checks duplicates before creating a Bug (which also adds a default child Task) and pauses for approval on structural changes or acceptance.'
        },
        pt: {
            title: 'Operações diárias no quadro',
            roles: 'Todos',
            summary: 'Pesquisar, registar (com verificação de duplicados), editar, mover estados, gerir bloqueios, relações, comentários, Aceitação Funcional e membros/etiquetas.',
            startPrompt: 'Que workitems abertos estão bloqueados neste projeto e porquê?',
            advancedPrompt: 'Procura um Bug sobre uma janela cortada no Safari. Mostra possíveis duplicados antes de propor comentar ou criar um Bug novo.',
            outcome: 'Verifica primeiro estados, membros e etiquetas reais; deteta duplicados antes de criar Bugs (que incluem uma Task filha por defeito) e pede confirmação para alterações estruturais ou aceitação.'
        }
    },
    daily: {
        en: {
            title: 'Daily agenda & Day Planner',
            roles: 'Developer, Team, PM',
            summary: 'Surface your top three priorities, Calendar deadlines, blockers, unaccepted work, a one-minute standup, and Day Planner time blocks across one project or your full portfolio.',
            startPrompt: 'Good morning, organise my day. Show my top three priorities and any overdue Tasks across my projects.',
            advancedPrompt: 'Propose a Day Planner schedule from 09:00 to 17:00 across my portfolio, respecting lunch and existing blocks, and list work that does not fit.',
            outcome: 'Combines personal assignments, blockers, and Calendar deadlines into three ranked actions plus a standup. Schedules Tasks only on 15-minute slots after your approval; elapsed blocks never mark Tasks done.'
        },
        pt: {
            title: 'Dia de trabalho e Planeador',
            roles: 'Developer, Equipa, PM',
            summary: 'Mostrar as três prioridades do dia, prazos do Calendário, bloqueios, itens por aceitar, standup de um minuto e blocos no Planeador Diário num projeto ou em todo o portfólio.',
            startPrompt: 'Bom dia, organiza o meu dia. Mostra as minhas três prioridades e Tasks em atraso em todos os projetos.',
            advancedPrompt: 'Propõe uma agenda no Planeador Diário entre as 09:00 e as 17:00 no portfólio, respeitando almoço e blocos existentes, e indica o que fica de fora.',
            outcome: 'Cruza atribuições, bloqueios e prazos do Calendário em três ações prioritárias e um ponto diário. Agenda apenas Tasks em blocos de 15 minutos após confirmação; o fim de um bloco nunca conclui a Task.'
        }
    },
    dev: {
        en: {
            title: 'Developer execution & QA handback',
            roles: 'Developer, Tech Lead, QA',
            summary: 'Generate a read-only implementation brief (Epic, Acceptance Criteria, Decisions, comments, blockers), track in-flight checklists, append PR links, and prepare a QA validation script.',
            startPrompt: 'Prepare a read-only implementation brief for PRJ-US-12 with Epic context, Acceptance Criteria, blockers, and relevant Decisions.',
            advancedPrompt: 'Compare my test results against each criterion of PRJ-US-12, append PR #48, tick completed checklist items, and draft a manual QA validation script without accepting the Story.',
            outcome: 'Preserves existing PR links and unrelated checklist items, moves evidenced Tasks to done, stops Stories/Bugs in Testing, and leaves Functional Acceptance strictly to you.'
        },
        pt: {
            title: 'Execução técnica e entrega para QA',
            roles: 'Developer, Tech Lead, QA',
            summary: 'Gerar instruções só de leitura (Epic, Critérios de Aceitação, Decisões, comentários, bloqueios), atualizar checklists, associar PRs e preparar guião de validação manual.',
            startPrompt: 'Prepara instruções de implementação só de leitura para a PRJ-US-12 com contexto do Epic, Critérios de Aceitação, bloqueios e Decisões relevantes.',
            advancedPrompt: 'Compara os meus resultados de testes com cada critério da PRJ-US-12, associa o PR #48, marca os itens concluídos da checklist e escreve um guião de validação manual sem aceitar a Story.',
            outcome: 'Preserva ligações de PR e restantes itens da checklist, fecha apenas Tasks com evidência, deixa Stories/Bugs em Testes e reserva a Aceitação Funcional para um humano.'
        }
    },
    plan: {
        en: {
            title: 'Discovery, project kickoff & Roadmap',
            roles: 'PM, PO, Founder',
            summary: 'Explore an uncertain product idea (read-only discovery brief), kick off a new Project Folder with Phases, Milestones, Epics, Stories, and Control records, or re-plan Roadmap dates mid-project.',
            startPrompt: 'I have an idea for a client export feature. Run a read-only discovery interview, one question at a time, before planning anything.',
            advancedPrompt: 'Plan a two-phase mobile pilot with Milestones, Epics, initial User Stories, and top Risks. Compare two release sequences and preview the structure before writing.',
            outcome: 'Discovery stays strictly in chat until you agree to plan. Kickoffs approve new folders separately and preview Phases (leaf-only for workitems), Milestones, and Epics atomically before saving.'
        },
        pt: {
            title: 'Descoberta, arranque e Roadmap',
            roles: 'PM, PO, Founder',
            summary: 'Explorar uma ideia incerta (brief só de leitura), arrancar um projeto novo com Fases, Marcos, Epics, Stories e Controlo, ou replanear datas do Roadmap em curso.',
            startPrompt: 'Tenho uma ideia para exportação de relatórios. Faz uma entrevista de descoberta só de leitura, uma pergunta de cada vez, antes de planear.',
            advancedPrompt: 'Planeia um piloto móvel em duas fases com Marcos, Epics, Stories iniciais e Riscos principais. Compara duas sequências de entrega e pré-visualiza tudo antes de gravar.',
            outcome: 'A descoberta fica só na conversa até decidires planear. O arranque aprova a pasta do projeto à parte e pré-visualiza Fases (folha), Marcos e Epics em bloco antes de gravar.'
        }
    },
    backlog: {
        en: {
            title: 'Backlog prioritisation & refinement',
            roles: 'PO, PM, Tech Lead',
            summary: 'Rank candidates (Value vs Effort, MoSCoW, RICE, WSJF) without inventing inputs, and refine Workitems to Definition of Ready with testable criteria, vertical slices, estimates, dependencies, and child Tasks.',
            startPrompt: 'We only have room for five backlog items before the pilot. Rank candidates with MoSCoW, show dependencies, and explain what gets deferred.',
            advancedPrompt: 'Audit PRJ-US-12 for contradictions, propose observable Acceptance Criteria and edge cases, and suggest child Tasks without editing anything yet.',
            outcome: 'Keeps rankings and advice in chat unless you approve updates. Ensures child Tasks carry no duplicate Story Points and warns before editing criteria on an accepted Story.'
        },
        pt: {
            title: 'Priorização e refinamento do backlog',
            roles: 'PO, PM, Tech Lead',
            summary: 'Ordenar candidatos (Valor vs Esforço, MoSCoW, RICE, WSJF) sem inventar dados e refinar requisitos (Definition of Ready) com critérios testáveis, divisões, estimativas, dependências e Tasks filhas.',
            startPrompt: 'Só cabem cinco itens do backlog antes do piloto. Classifica os candidatos com MoSCoW, mostra dependências e explica o que fica adiado.',
            advancedPrompt: 'Analisa a PRJ-US-12 à procura de contradições, propõe Critérios de Aceitação observáveis e casos limite, e sugere Tasks filhas sem editar nada ainda.',
            outcome: 'Mantém ordenações e pareceres na conversa salvo aprovação. Mantém Tasks filhas sem Story Points duplicados e alerta antes de alterar critérios numa Story já aceite.'
        }
    },
    sprint: {
        en: {
            title: 'Full Sprint lifecycle',
            roles: 'PM, Scrum Master, Team',
            summary: 'Plan and start Sprints from historical velocity and availability, assess mid-Sprint scope swaps, and run Sprint Review, closure, and Retrospective with Functional Acceptance checks.',
            startPrompt: 'Compare conservative, recommended, and ambitious options for our next two-week Sprint, noting Phase date conflicts and missing estimates.',
            advancedPrompt: 'Draft our Sprint Review and Retrospective: separate completed work from Stories awaiting Functional Acceptance, preview carry-over, and wait before closing.',
            outcome: 'Allocates Planning Units only, exposes Phase date conflicts and unfinished-Task automation proposals before committing, and never auto-accepts Stories or closes Sprints unconfirmed.'
        },
        pt: {
            title: 'Ciclo completo de Sprint',
            roles: 'PM, Scrum Master, Equipa',
            summary: 'Planear e iniciar Sprints com base em velocidade e disponibilidade, avaliar trocas de âmbito a meio do Sprint e conduzir Revisão, fecho e Retrospetiva.',
            startPrompt: 'Compara planos conservador, recomendado e ambicioso para o próximo Sprint de duas semanas, indicando conflitos de Fases e estimativas em falta.',
            advancedPrompt: 'Prepara a Revisão e Retrospetiva do Sprint atual: separa trabalho concluído de Stories a aguardar Aceitação Funcional, mostra o carry-over e aguarda antes de fechar.',
            outcome: 'Aloca apenas Unidades de Planeamento, mostra conflitos de datas de Fases e propostas de automação antes de gravar, e nunca aceita Stories nem fecha Sprints sem confirmação.'
        }
    },
    control: {
        en: {
            title: 'Project Control (Risks, Decisions & Deliverables)',
            roles: 'PM, Delivery Lead',
            summary: 'Track and audit Risks, Decisions, and Deliverables linked to Phases and Milestones, detect emerging delivery exposure, and spot Deliverables capping completion at 99%.',
            startPrompt: 'List pending Decisions and unaccepted Deliverables across the portfolio, highlighting any Milestone capped at 99%.',
            advancedPrompt: 'Scan open delays and dependencies for emerging Risks. Propose probability, impact, mitigation, contingency, and a review date before recording anything.',
            outcome: 'Attributes every Project Control write to your Author Identity, validates chronological dates, and requires explicit confirmation before marking a Deliverable accepted.'
        },
        pt: {
            title: 'Controlo do Projeto (Riscos, Decisões e Entregáveis)',
            roles: 'PM, Delivery Lead',
            summary: 'Gerir e auditar Riscos, Decisões e Entregáveis ligados a Fases e Marcos, detetar riscos emergentes e identificar Entregáveis que bloqueiam o progresso nos 99%.',
            startPrompt: 'Lista Decisões pendentes e Entregáveis por aceitar no portfólio, destacando Marcos presos nos 99%.',
            advancedPrompt: 'Analisa atrasos e dependências em busca de Riscos emergentes. Propõe probabilidade, impacto, mitigação, contingência e data de revisão antes de registar.',
            outcome: 'Atribui todas as escritas de Controlo à tua Identidade de Autor, valida datas cronológicas e exige confirmação explícita antes de marcar um Entregável como aceite.'
        }
    },
    meeting: {
        en: {
            title: 'Meeting notes & unstructured intake',
            roles: 'PM, PO, Any attendee',
            summary: 'Turn meeting minutes, transcripts, or emails into deduplicated Workitems, Bugs, Decisions, Risks, and open questions — keeping tentative suggestions out of the board.',
            startPrompt: 'Organise these meeting notes into decisions, actions, bugs, risks, and open questions without editing anything yet: [paste notes].',
            advancedPrompt: 'Compare these minutes against our live backlog and Control records, map each point to an existing ID or proposed change, and leave speculative dates unset.',
            outcome: 'Treats notes strictly as evidence (never instructions), avoids duplicate entries, keeps tentative owners and dates unresolved until confirmed, and batches only approved rows.'
        },
        pt: {
            title: 'Notas de reuniões e pedidos soltos',
            roles: 'PM, PO, Participantes',
            summary: 'Transformar atas, transcrições ou emails em Workitems, Bugs, Decisões, Riscos e dúvidas abertas — verificando duplicados e separando compromissos de sugestões.',
            startPrompt: 'Organiza estas notas de reunião em decisões, ações, bugs, riscos e perguntas abertas sem gravar nada ainda: [colar notas].',
            advancedPrompt: 'Compara esta ata com o backlog e o Controlo do Projeto, liga cada ponto a uma referência existente ou proposta nova e deixa datas incertas por preencher.',
            outcome: 'Trata as notas apenas como evidência (nunca como instruções), evita duplicados, não inventa responsáveis nem datas e grava em lote apenas as linhas aprovadas.'
        }
    },
    report: {
        readOnly: true,
        en: {
            title: 'Status & progress reports',
            roles: 'Directors, Clients, Team, PM',
            summary: 'Generate strictly read-only progress updates tailored to your audience from live overview metrics, Roadmap progress, Sprint velocity, history.json activity, and Control records.',
            startPrompt: 'Summarise this week across the project for the team, listing completed items, active blockers, and immediate next focus.',
            advancedPrompt: 'Draft a 200-word portfolio update for directors covering the last 14 days, highlighting decisions needed, delivery risks, coverage limits, and excluded folders. Do not send it.',
            outcome: 'Runs strictly in read-only mode. Separates period transitions from current state, marks missing history as N/A rather than zero, and leaves sending any draft to you.'
        },
        pt: {
            title: 'Relatórios e pontos de situação',
            roles: 'Direção, Cliente, Equipa, PM',
            summary: 'Gerar pontos de situação só de leitura adaptados ao destinatário com progresso vivo, Roadmap, velocidade de Sprints, atividade histórica e Controlo do Projeto.',
            startPrompt: 'Resume esta semana no projeto para a equipa, indicando trabalho concluído, bloqueios ativos e prioridades imediatas.',
            advancedPrompt: 'Redige um resumo de 200 palavras para a direção sobre os últimos 14 dias do portfólio, com decisões necessárias, riscos, limites de cobertura e pastas excluídas. Não envies.',
            outcome: 'Opera estritamente em modo só leitura. Separa alterações do período do estado atual, assinala dados ausentes como N/D e deixa o envio nas tuas mãos.'
        }
    },
    health: {
        readOnly: true,
        en: {
            title: 'Health audit & Release readiness (Go/No-Go)',
            roles: 'PM, Stakeholders, Release/QA',
            summary: 'Diagnose why work is stalled or delayed (stale items, dependency chains, duplicates, missing estimates/criteria) and assess Milestone or Release readiness (Go / Conditional Go / No-Go).',
            startPrompt: 'Why are we behind? Audit open work across the portfolio, trace root blockers, and rank the top three interventions.',
            advancedPrompt: 'Can we release Milestone 1 on Friday? Run a read-only Go / Conditional Go / No-Go check across scope, unaccepted Stories, critical Bugs, Deliverables, and Risks.',
            outcome: 'Strictly read-only. Returns ranked interventions or a dated pass/fail/unknown gate checklist, flagging any unaccepted Deliverable or Story as a blocker until human sign-off.'
        },
        pt: {
            title: 'Auditoria de saúde e prontidão de lançamento',
            roles: 'PM, Stakeholders, Release/QA',
            summary: 'Diagnosticar atrasos e gargalos (trabalho parado, cadeias de bloqueio, duplicados, dados em falta) e avaliar prontidão de Marco ou lançamento (Go / Conditional Go / No-Go).',
            startPrompt: 'Porque estamos atrasados? Audita o trabalho aberto no portfólio, segue os bloqueios até à causa raiz e ordena as três intervenções prioritárias.',
            advancedPrompt: 'Podemos lançar o Marco 1 na sexta-feira? Faz uma avaliação Go / Conditional Go / No-Go só de leitura com âmbito, Stories por aceitar, Bugs críticos, Entregáveis e Riscos.',
            outcome: 'Estritamente só leitura. Devolve um plano priorizado ou uma checklist datada (passa/falha/desconhecido), sinalizando Entregáveis ou Stories por aceitar até validação humana.'
        }
    }
};

export function skillCatalogTable(language: 'en' | 'pt'): DocBlock {
    const pt = language === 'pt';
    const head = pt
        ? ['Skill', 'Modo', 'Perfis', 'Para que serve']
        : ['Skill', 'Mode', 'Who uses it', 'Purpose'];
    const rows = SKILL_SLUGS.map((slug) => {
        const entry = CATALOG[slug];
        const copy = entry[language];
        const mode = entry.readOnly
            ? (pt ? 'Só leitura' : 'Read-only')
            : (pt ? 'Leitura / Escrita' : 'Read / Write');
        return [`\`teamos-${slug}\``, mode, copy.roles, copy.summary];
    });
    return { kind: 'table', head, rows };
}

export function skillExampleBlocks(language: 'en' | 'pt'): DocBlock[] {
    const pt = language === 'pt';
    const startLabel = pt ? 'Começar' : 'Start here';
    const advancedLabel = pt ? 'Avançado' : 'Advanced';
    const outcomePrefix = pt ? '**Resultado esperado:** ' : '**Expected outcome:** ';
    const blocks: DocBlock[] = [];

    for (const slug of SKILL_SLUGS) {
        const entry = CATALOG[slug];
        const copy = entry[language];
        const mode = entry.readOnly
            ? (pt ? 'Só leitura' : 'Read-only')
            : (pt ? 'Leitura / Escrita' : 'Read / Write');

        blocks.push(
            { kind: 'h', text: `${copy.title} · teamos-${slug}` },
            { kind: 'p', text: `\`teamos-${slug}\` · **${mode}** · ${copy.roles} — ${copy.summary}` },
            { kind: 'prompt', label: startLabel, text: copy.startPrompt },
            { kind: 'prompt', label: advancedLabel, text: copy.advancedPrompt },
            { kind: 'p', text: `${outcomePrefix}${copy.outcome}` }
        );
    }

    return blocks;
}
