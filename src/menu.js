/**
 * Menu do bot
 *
 * @author bot_marc
 */
import pkg from "../package.json" with { type: "json" };
import { BOT_NAME } from "./config.js";
import { getPrefix } from "./utils/database.js";
import { readMore } from "./utils/index.js";

export function menuMessage(groupJid) {
  const date = new Date();

  const prefix = getPrefix(groupJid);

  return `╭━━⪩ BEM VINDO! ⪨━━${readMore()}
▢
▢ • ${BOT_NAME}
▢ • Data: ${date.toLocaleDateString("pt-br")}
▢ • Hora: ${date.toLocaleTimeString("pt-br")}
▢ • Prefixo: ${prefix}
▢ • Versão: ${pkg.version}
▢
╰━━─「🪐」─━━

╭━━⪩ ADMINS ⪨━━
▢
▢ • ${prefix}abrir
▢ • ${prefix}add-auto-responder
▢ • ${prefix}agendar-mensagem
▢ • ${prefix}anti-audio (1/0)
▢ • ${prefix}anti-call (1/0)
▢ • ${prefix}anti-document (1/0)
▢ • ${prefix}anti-event (1/0)
▢ • ${prefix}anti-image (1/0)
▢ • ${prefix}anti-link (1/0)
▢ • ${prefix}anti-lottie-sticker (1/0)
▢ • ${prefix}anti-payment (1/0)
▢ • ${prefix}anti-product (1/0)
▢ • ${prefix}anti-sticker (1/0)
▢ • ${prefix}anti-status-grupo (1/0)
▢ • ${prefix}anti-video (1/0)
▢ • ${prefix}auto-responder (1/0)
▢ • ${prefix}auto-sticker (1/0)
▢ • ${prefix}ban
▢ • ${prefix}delete
▢ • ${prefix}delete-auto-responder
▢ • ${prefix}exit (1/0)
▢ • ${prefix}fechar
▢ • ${prefix}hidetag
▢ • ${prefix}limpar-chat
▢ • ${prefix}link-grupo
▢ • ${prefix}list-auto-responder
▢ • ${prefix}mute
▢ • ${prefix}off
▢ • ${prefix}on
▢ • ${prefix}only-admin (1/0)
▢ • ${prefix}promover
▢ • ${prefix}rebaixar
▢ • ${prefix}revelar
▢ • ${prefix}saldo
▢ • ${prefix}set-menu-image
▢ • ${prefix}set-prefix
▢ • ${prefix}set-proxy
▢ • ${prefix}statusgrupo
▢ • ${prefix}unmute
▢ • ${prefix}welcome (1/0)
▢
╰━━─「⭐」─━━

╭━━⪩ PRINCIPAL ⪨━━
▢
▢ • ${prefix}cep
▢ • ${prefix}assinatura 💳
▢ • ${prefix}exemplos-de-mensagens
▢ • ${prefix}fake-chat
▢ • ${prefix}fsom 🔊
▢ • ${prefix}info
▢ • ${prefix}pagar 💳
▢ • ${prefix}meu-lid
▢ • ${prefix}perfil
▢ • ${prefix}ping
▢ • ${prefix}rank
▢ • ${prefix}raw-message
▢ • ${prefix}rename
▢ • ${prefix}sticker
▢ • ${prefix}to-gif
▢ • ${prefix}to-image
▢ • ${prefix}to-mp3
▢
╰━━─「🚀」─━━

╭━━⪩ DOWNLOADS ⪨━━
▢
▢ • ${prefix}insta (link do reels)
▢ • ${prefix}pinterest (link do pin)
▢ • ${prefix}play (sua música aqui)
▢ • ${prefix}tiktok (link do vídeo)
▢ • ${prefix}tiktok-audio (link do vídeo)
▢ • ${prefix}video (seu vídeo aqui)
▢ • ${prefix}x (link do post)
▢
╰━━─「🎶」─━━

╭━━⪩ BRINCADEIRAS ⪨━━
▢
▢ • ${prefix}2048 🎮 (só Android)
▢ • ${prefix}abracar
▢ • ${prefix}beijar
▢ • ${prefix}bolsonarista 🇧🇷
▢ • ${prefix}campominado 💣 (só Android)
▢ • ${prefix}corno 🐂
▢ • ${prefix}dado
▢ • ${prefix}dama ♟️
▢ • ${prefix}forca 🪢
▢ • ${prefix}fuzilar 🪖
▢ • ${prefix}gay 🏳️‍🌈
▢ • ${prefix}jantar
▢ • ${prefix}lesbica 👭
▢ • ${prefix}lutar
▢ • ${prefix}matar
▢ • ${prefix}petista 🚩
▢ • ${prefix}ppt ✊✋✌️
▢ • ${prefix}rankforca 🪢
▢ • ${prefix}rankgay 🏳️‍🌈
▢ • ${prefix}socar
▢ • ${prefix}velha ❌⭕
▢
╰━━─「🎡」─━━

╭━━⪩ GOLD & ECONOMIA 🪙 ⪨━━
▢
▢ • ${prefix}gold 🪙 (seu saldo)
▢ • ${prefix}diario 🎁 (presente do dia)
▢ • ${prefix}cassino 🎰 (tente o 7️⃣7️⃣7️⃣)
▢ • ${prefix}peixe 🎣 (pesca e ganha gold)
▢ • ${prefix}pet 🐾 (cuida e ganha gold)
▢ • ${prefix}r ⚔️ (RPG: caça, duelo e loja)
▢ • ${prefix}roubar 🦹 (rouba gold de alguém)
▢ • ${prefix}doar 🎁 (doa gold pra alguém)
▢ • ${prefix}escudo 🛡️ (imune a roubo)
▢ • ${prefix}rankgold 🪙 (mais ricos)
▢ • ${prefix}rankcassino 🎰 (sorte no 777)
▢ • ${prefix}rankpesca 🎣 (maiores pescadores)
▢
╰━━─「💰」─━━


╭━━⪩ CANVAS ⪨━━
▢
▢ • ${prefix}blur
▢ • ${prefix}contraste
▢ • ${prefix}espelhar
▢ • ${prefix}gray
▢ • ${prefix}pixel
▢
╰━━─「❇」─━━`;
}
