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
▢ • ${prefix}abracar
▢ • ${prefix}beijar
▢ • ${prefix}bolsonarista 🇧🇷
▢ • ${prefix}corno 🐂
▢ • ${prefix}dado
▢ • ${prefix}dama ♟️
▢ • ${prefix}diario 🎁
▢ • ${prefix}forca 🪢
▢ • ${prefix}fuzilar 🪖
▢ • ${prefix}gay 🏳️‍🌈
▢ • ${prefix}gold 🪙
▢ • ${prefix}jantar
▢ • ${prefix}lesbica 👭
▢ • ${prefix}lutar
▢ • ${prefix}matar
▢ • ${prefix}peixe 🎣
▢ • ${prefix}pet 🐾
▢ • ${prefix}petista 🚩
▢ • ${prefix}ppt ✊✋✌️
▢ • ${prefix}rankgay 🏳️‍🌈
▢ • ${prefix}rankgold 🪙
▢ • ${prefix}rankpesca 🎣
▢ • ${prefix}roubar 🦹
▢ • ${prefix}escudo 🛡️
▢ • ${prefix}socar
▢ • ${prefix}velha ❌⭕
▢
╰━━─「🎡」─━━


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
