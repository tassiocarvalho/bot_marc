import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Patch de compatibilidade do bot_marc para o Baileys 7.x (>= 7.4).
// A partir do 7.4 o Baileys tem botoes/listas/carrossel NATIVOS, porem com
// um formato novo (replyButtons / list / interactive.carousel). O codigo do
// bot ainda monta os formatos antigos (buttons / sections / cards). Este
// patch insere um TRADUTOR no inicio de generateWAMessageContent que converte
// o formato antigo no novo, deixando o motor oficial do Baileys fazer o resto
// (inclusive o biz-node no envio, que agora e nativo). Nada mais precisa ser
// alterado: audioStickerMessage e groupStatusMessageV2 ja sao nativos no 7.4.

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baileysDir = path.join(rootDir, 'node_modules', 'baileys');
const marker = '// Alterado por: bot_marc';

const files = {
    utils: path.join(baileysDir, 'lib', 'Utils', 'messages.js')
};

const read = filePath => {
    if (!existsSync(filePath)) {
        throw new Error(`Arquivo nao encontrado: ${filePath}`);
    }
    return readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
};

const write = (filePath, contents) => {
    writeFileSync(filePath, contents.endsWith('\n') ? contents : `${contents}\n`);
};

const ensureHeader = contents => (
    contents.startsWith(marker) ? contents : `${marker}\n${contents}`
);

const insertBefore = (contents, anchor, addition, sentinel, filePath) => {
    if (contents.includes(sentinel)) {
        return contents;
    }
    if (!contents.includes(anchor)) {
        throw new Error(`Anchor nao encontrado em ${filePath}: ${anchor.slice(0, 80)}`);
    }
    return contents.replace(anchor, `${addition}\n${anchor}`);
};

// Corpo do tradutor, injetado como funcao no modulo do Baileys.
const TRANSLATOR = `const __botMarcToQuickReply = (b, i) => ({
    type: 'quick_reply',
    id: b?.buttonId || b?.id || \`btn_\${i + 1}\`,
    text: b?.buttonText?.displayText || b?.displayText || b?.text || \`Opcao \${i + 1}\`
});
const __botMarcHeader = (src) => {
    const h = {};
    if (src.title) h.title = src.title;
    if (src.image) h.image = src.image;
    else if (src.video) h.video = src.video;
    return Object.keys(h).length ? h : undefined;
};
// Converte os formatos antigos (buttons/sections/cards/interactiveButtons/
// templateButtons) para o formato nativo do Baileys 7.4+.
const __botMarcTranslateLegacyUI = (message) => {
    if (!message || typeof message !== 'object') return;
    if (message.interactive || message.replyButtons || message.list || message.template) return;

    // CARROSSEL: cards[] -> interactive.carousel
    if (Array.isArray(message.cards) && message.cards.length) {
        message.interactive = {
            body: message.text || undefined,
            footer: message.footer || undefined,
            header: (message.title || message.subtitle)
                ? { title: message.title, subtitle: message.subtitle }
                : undefined,
            carousel: {
                cards: message.cards.map((card) => ({
                    header: {
                        ...(card.image ? { image: card.image } : card.video ? { video: card.video } : {}),
                        ...(card.title ? { title: card.title } : {})
                    },
                    body: card.caption || undefined,
                    footer: card.footer || undefined,
                    buttons: (card.buttons || []).map(__botMarcToQuickReply)
                }))
            }
        };
        return;
    }

    // LISTA: sections[] -> list
    if (Array.isArray(message.sections) && message.sections.length) {
        message.list = {
            body: message.text || '',
            buttonText: message.buttonText || message.title || 'Selecionar',
            title: message.title || undefined,
            footer: message.footer || undefined,
            sections: message.sections.map((s) => ({
                title: s.title,
                rows: (s.rows || []).map((r, i) => ({
                    id: r.rowId || r.id || \`row_\${i + 1}\`,
                    title: r.title,
                    description: r.description
                }))
            }))
        };
        if (message.viewOnce === undefined) message.viewOnce = true;
        return;
    }

    // BOTOES (quick reply): buttons[] -> replyButtons
    if (Array.isArray(message.buttons) && message.buttons.length) {
        message.replyButtons = {
            body: message.text || message.caption || '',
            footer: message.footer || undefined,
            header: __botMarcHeader(message),
            buttons: message.buttons.map((b, i) => ({
                id: b?.buttonId || b?.id || \`btn_\${i + 1}\`,
                text: b?.buttonText?.displayText || b?.displayText || b?.text || \`Opcao \${i + 1}\`
            }))
        };
        if (message.viewOnce === undefined) message.viewOnce = true;
        return;
    }

    // NATIVE FLOW direto: interactiveButtons[] -> interactive.nativeFlow
    if (Array.isArray(message.interactiveButtons) && message.interactiveButtons.length) {
        message.interactive = {
            body: message.text || message.caption || undefined,
            footer: message.footer || undefined,
            header: __botMarcHeader(message),
            nativeFlow: {
                buttons: message.interactiveButtons.map((b, i) => (
                    b?.name ? { name: b.name, buttonParamsJson: b.buttonParamsJson, params: b.params } : __botMarcToQuickReply(b, i)
                ))
            }
        };
        return;
    }

    // TEMPLATE antigo: templateButtons[] -> template
    if (Array.isArray(message.templateButtons) && message.templateButtons.length) {
        message.template = {
            body: message.text || message.caption || '',
            footer: message.footer || undefined,
            header: __botMarcHeader(message),
            buttons: message.templateButtons
        };
        return;
    }
};`;

const patchUtils = () => {
    const filePath = files.utils;
    let contents = ensureHeader(read(filePath));

    // 1) injeta o tradutor antes da funcao
    contents = insertBefore(
        contents,
        'export const generateWAMessageContent = async (message, options) => {',
        TRANSLATOR,
        '__botMarcTranslateLegacyUI',
        filePath
    );

    // 2) chama o tradutor no inicio da funcao, antes do calculo de isViewOnce
    contents = insertBefore(
        contents,
        `    let m = {};
    const isViewOnce = hasOptionalProperty(message, 'viewOnce') && !!message.viewOnce;`,
        '    __botMarcTranslateLegacyUI(message);',
        '    __botMarcTranslateLegacyUI(message);',
        filePath
    );

    write(filePath, contents);
};

if (!existsSync(baileysDir)) {
    throw new Error(`Baileys nao instalado em ${baileysDir}. Rode npm i antes.`);
}

patchUtils();

console.log('[patch-baileys] Tradutor de UI (botoes/lista/carrossel) aplicado em baileys/lib/Utils/messages.js.');
