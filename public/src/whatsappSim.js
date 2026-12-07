/**
 * AuraVoz AI — Motor de Conversaciones y Notificaciones de WhatsApp en Tiempo Real
 * Simula con fidelidad la cola de notificaciones entrantes y respuestas directas (RemoteInput)
 * que en Android ejecuta WhatsAppNotificationService.kt.
 */

export const PRESET_INCOMING_SCENARIOS = {
  long_partner: {
    contact: 'Carlos Socio',
    avatar: 'CS',
    role: 'Socio del Proyecto',
    messages: [
      'Hola hermano, ¿cómo vas? Espero que todo esté saliendo súper bien hoy por allá, te escribo rapidito mientras voy saliendo de la oficina.',
      'Oye mira, estuve revisando todas las láminas que vimos ayer con calma y la verdad varios detalles quedaron bien, aunque di un par de vueltas con el equipo de diseño.',
      'Lo urgente es que el cliente principal quiere adelantar la reunión de cierre para hoy a las 5:00 PM por Meet y necesito saber si confirmas tu asistencia y si aprobamos el presupuesto final de $1,800 dólares antes de enviarle el contrato.'
    ]
  },
  quick_family: {
    contact: 'Mamá',
    avatar: 'MA',
    role: 'Familia',
    messages: [
      'Hijo buenas noches, ¿a qué hora calculas llegar a casa hoy? Avísame por favor si puedes pasar comprando pan caliente de camino.'
    ]
  },
  noisy_group: {
    contact: 'Grupo Trabajo',
    avatar: 'GT',
    role: 'Grupo · 18 miembros',
    messages: [
      'Jajaja vieron el meme que mandó Pedro hace rato en el pasillo.',
      'Alguien dejó las luces del estacionamiento 3 prendidas otra vez.',
      'Recuerden que el viernes hay compartir opcional después de las 6 pm en la terraza.'
    ]
  }
};

export class WhatsAppBridgeStore {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.activeChat = 'Carlos Socio';
    this.pendingQueue = []; // Cola de notificaciones aún no procesadas por voz

    this.threads = {
      'Carlos Socio': {
        contact: 'Carlos Socio',
        avatar: 'CS',
        subtitle: 'en línea',
        unread: 0,
        messages: [
          {
            id: 'm-init-1',
            from: 'them',
            text: 'Quedamos atentos al lanzamiento de la beta hoy.',
            time: '21:40',
            status: 'read'
          }
        ]
      },
      'Mamá': {
        contact: 'Mamá',
        avatar: 'MA',
        subtitle: 'últ. vez hoy 21:55',
        unread: 0,
        messages: [
          {
            id: 'm-init-2',
            from: 'me',
            text: 'Más tarde te aviso apenas salga ma.',
            time: '20:15',
            status: 'sent'
          }
        ]
      },
      'Grupo Trabajo': {
        contact: 'Grupo Trabajo',
        avatar: 'GT',
        subtitle: 'Ana, Pedro, Tú...',
        unread: 0,
        messages: [
          {
            id: 'm-init-3',
            from: 'them',
            text: 'Bienvenidos al canal general del equipo.',
            time: '18:00',
            status: 'read'
          }
        ]
      }
    };
  }

  _nowTime() {
    return new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  }

  receiveIncomingWhatsApp({ contact, avatar, subtitle, messages, sourceApp = 'WhatsApp', silentQueue = false }) {
    const texts = (Array.isArray(messages) ? messages : [String(messages)]).filter((t) => String(t || '').trim());
    if (!texts.length) return null;

    if (!this.threads[contact]) {
      const initials =
        avatar ||
        contact
          .split(' ')
          .map((w) => w[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();
      this.threads[contact] = {
        contact,
        avatar: initials,
        subtitle: subtitle || sourceApp || 'en línea',
        unread: 0,
        messages: []
      };
    }

    const thread = this.threads[contact];
    if (subtitle) thread.subtitle = subtitle;
    const time = this._nowTime();
    const addedIds = [];
    const addedTexts = [];

    // Evitar duplicados si sincronizamos notificaciones activas que ya están en pantalla
    const recentTexts = new Set(thread.messages.slice(-5).map((m) => `${m.from}:${m.text}`));

    for (const txt of texts) {
      if (silentQueue && recentTexts.has(`them:${txt}`)) {
        continue;
      }
      const id = `wa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      thread.messages.push({
        id,
        from: 'them',
        text: txt,
        time,
        status: 'unread'
      });
      thread.unread += 1;
      addedIds.push(id);
      addedTexts.push(txt);
    }

    if (!addedTexts.length) {
      return this.pendingQueue.find((p) => p.contact === contact) || null;
    }

    const notificationPacket = {
      id: `notif-${Date.now()}`,
      contact,
      sourceApp,
      texts: addedTexts,
      combinedText: addedTexts.join(' '),
      messageIds: addedIds,
      receivedAt: time
    };

    this.pendingQueue.unshift(notificationPacket);
    this.activeChat = contact;
    this._emit();
    return notificationPacket;
  }

  getCurrentPendingNotification() {
    return this.pendingQueue[0] || null;
  }

  markCurrentNotificationHandled(resolution = 'read') {
    const current = this.pendingQueue.shift();
    if (current && this.threads[current.contact]) {
      const thread = this.threads[current.contact];
      thread.unread = 0;
      for (const msg of thread.messages) {
        if (current.messageIds.includes(msg.id)) {
          msg.status = resolution;
        }
      }
    }
    this._emit();
    return current;
  }

  sendWhatsAppReply(targetContact, replyText) {
    let resolvedContact = targetContact || this.getCurrentPendingNotification()?.contact || this.activeChat;

    // Búsqueda flexible por nombre parcial ("carlos" -> "Carlos Socio", "mama" -> "Mamá")
    const normalize = (s) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    const targetNorm = normalize(resolvedContact);
    const existingMatch = Object.keys(this.threads).find((k) => normalize(k).includes(targetNorm));
    if (existingMatch) {
      resolvedContact = existingMatch;
    } else if (!this.threads[resolvedContact]) {
      this.threads[resolvedContact] = {
        contact: resolvedContact,
        avatar: resolvedContact.slice(0, 2).toUpperCase(),
        subtitle: 'en línea',
        unread: 0,
        messages: []
      };
    }

    const thread = this.threads[resolvedContact];
    const sentMsg = {
      id: `out-${Date.now()}`,
      from: 'me',
      text: replyText,
      time: this._nowTime(),
      status: 'sent_by_ai',
      via: 'AuraVoz AI'
    };

    thread.messages.push(sentMsg);
    thread.unread = 0;

    // Si respondemos al mensaje en cola activa, queda atendido
    if (this.pendingQueue[0]?.contact === resolvedContact) {
      this.pendingQueue.shift();
    }

    this.activeChat = resolvedContact;
    this._emit();
    return { contact: resolvedContact, message: sentMsg };
  }

  selectChat(contact) {
    if (this.threads[contact]) {
      this.activeChat = contact;
      this._emit();
    }
  }

  getTotalUnread() {
    return Object.values(this.threads).reduce((acc, t) => acc + t.unread, 0);
  }

  _emit() {
    this.onUpdate?.({
      threads: this.threads,
      activeChat: this.activeChat,
      pendingQueue: this.pendingQueue,
      totalUnread: this.getTotalUnread()
    });
  }
}
