/**
 * AuraVoz AI — Motor NLU y Resumidor 100% Offline en Español
 * Funciona con 0% de acceso a internet y latencia < 10ms.
 */

export function normalizeSpanish(text = '') {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¡!¿?.,;:"'()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Clasifica comandos naturales hablados desde los audífonos.
 */
export function parseVoiceCommand(rawText = '', context = {}) {
  const raw = (rawText || '').trim();
  const norm = normalizeSpanish(raw);

  if (!norm) {
    return { intent: 'UNKNOWN', confidence: 0, raw };
  }

  // 1. Interrupción / Resumen ("resúmelo", "muy largo resúmelo", "al grano", "dime el resumen")
  if (
    /\b(resumelo|resumemelo|resumen|sintetiza|sintetizalo|al grano|muy largo|acortalo|lo importante)\b/.test(norm)
  ) {
    return { intent: 'SUMMARIZE_MESSAGE', confidence: 0.98, raw };
  }

  // 2. Pasar / Saltar / Detener lectura ("pásalo", "siguiente", "ignóralo", "para", "silencio")
  if (
    /\b(pasalo|pasar|siguiente|ignoralo|ignorar|saltalo|saltar|omitelo|omitir|despues lo veo|callate|silencio|detente|basta)\b/.test(norm) ||
    norm === 'para' ||
    norm === 'no' ||
    norm === 'no gracias'
  ) {
    return { intent: 'SKIP_MESSAGE', confidence: 0.96, raw };
  }

  // 3. Responder mensaje de WhatsApp ("respóndele diciendo...", "dile a Carlos que...", "envía un mensaje a...")
  const directedMatch = raw.match(
    /(?:resp[oó]ndele|responde|cont[eé]stale|contesta|env[ií]ale|env[ií]a|m[aá]ndale|manda|escr[ií]bele|escribe|dile)\s+(?:un\s+(?:whatsapp|mensaje)\s+)?a\s+([A-Za-zÁÉÍÓÚáéíóúÑñ0-9 ]{2,25}?)\s+(?:diciendo(?:\s+que)?|que|:)\s+(.+)/i
  );
  if (directedMatch) {
    return {
      intent: 'REPLY_WHATSAPP',
      confidence: 0.97,
      targetContact: directedMatch[1].trim(),
      replyText: cleanDictatedBody(directedMatch[2]),
      raw
    };
  }

  const directReplyMatch = raw.match(
    /(?:por\s+favor\s+)?(?:resp[oó]ndele|responde|cont[eé]stale|contesta|dile|env[ií]ale|m[aá]ndale)(?:\s+directamente)?\s+(?:diciendo(?:\s+que)?|que)?\s*(.+)/i
  );
  if (directReplyMatch && directReplyMatch[1].trim().length > 1) {
    return {
      intent: 'REPLY_WHATSAPP',
      confidence: 0.95,
      targetContact: context.activeContact || null,
      replyText: cleanDictatedBody(directReplyMatch[1]),
      raw
    };
  }

  // 4. Leer mensaje pendiente ("léelo", "lee el mensaje", "qué dice", "sí", "dale")
  if (
    /\b(leelo|leemelo|lee el mensaje|leer mensaje|que dice|que me dijo|escuchar mensaje|leeme)\b/.test(norm) ||
    (context.hasPendingMessage && /^(si|si por favor|dale|ok|claro|a ver|dimelo|dime|lee)$/.test(norm))
  ) {
    return { intent: 'READ_MESSAGE', confidence: 0.96, raw };
  }

  // 5. Enseñar / Entrenar memoria del agente ("aprende que...", "recuerda siempre que...")
  const teachMatch = raw.match(
    /(?:aprende\s+que|recuerda\s+siempre\s+que|guarda\s+la\s+regla(?:\s+de\s+que)?|ten\s+en\s+cuenta\s+que)\s+(.+)/i
  );
  if (teachMatch) {
    return {
      intent: 'TEACH_RULE',
      confidence: 0.95,
      ruleText: teachMatch[1].trim(),
      raw
    };
  }

  // 6. Guardar Nota Rápida ("anota que...", "guarda una nota...", "apunta...")
  const noteMatch = raw.match(
    /(?:anota(?:\s+que)?|apunta(?:\s+que)?|toma\s+nota(?:\s+de\s+que)?|guarda\s+(?:una\s+)?nota(?:\s+diciendo)?)\s+(.+)/i
  );
  if (noteMatch) {
    return {
      intent: 'SAVE_NOTE',
      confidence: 0.94,
      noteText: noteMatch[1].trim(),
      raw
    };
  }

  // 7. Agregar Tarea / Recordatorio del día a día ("recuérdame...", "agrega tarea...")
  const taskMatch = raw.match(
    /(?:recu[eé]rdame|agrega\s+(?:la\s+)?tarea|a[nñ]ade\s+(?:la\s+)?tarea|nuevo\s+pendiente|tengo\s+que\s+recordar)\s+(.+)/i
  );
  if (taskMatch) {
    return {
      intent: 'ADD_TASK',
      confidence: 0.94,
      taskText: taskMatch[1].trim(),
      raw
    };
  }

  // 8. Consultar Tareas / Notas / Pendientes
  if (
    /\b(que tengo pendiente|mis pendientes|mis tareas|lee mis notas|que anote|mis recordatorios|agenda de hoy)\b/.test(norm)
  ) {
    return { intent: 'LIST_DAILY_ITEMS', confidence: 0.93, raw };
  }

  // 9. Redactar / Escribir textos bajo demanda ("redacta...", "escribe un correo...")
  const draftMatch = raw.match(
    /(?:redacta|escribe\s+un\s+(?:texto|correo|mensaje|borrador)|prepara\s+un\s+texto)\s+(?:sobre|para|diciendo|de)?\s*(.+)/i
  );
  if (draftMatch) {
    return {
      intent: 'DRAFT_TEXT',
      confidence: 0.92,
      topic: draftMatch[1].trim(),
      raw
    };
  }

  // 10. Consultar qué ha aprendido el agente
  if (/\b(que has aprendido|que sabes de mi|mi perfil|memoria del agente)\b/.test(norm)) {
    return { intent: 'QUERY_MEMORY', confidence: 0.93, raw };
  }

  // 11. Estado / Hora / Conexión / Ayuda
  if (/\b(que hora es|hora actual|estado del sistema|tienes internet|modo offline|que puedes hacer|ayuda)\b/.test(norm)) {
    return { intent: 'SYSTEM_STATUS', confidence: 0.92, raw };
  }

  // Fallback conversacional para motor local u online
  return { intent: 'GENERAL_QUERY', confidence: 0.6, query: raw, raw };
}

function cleanDictatedBody(text = '') {
  let clean = text.trim().replace(/^[,:\-\s]+/, '');
  if (!clean) return '';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/**
 * Motor Offline de Resumen Inteligente en Español para hilos largos de WhatsApp.
 * Extrae intención principal, horas, montos, preguntas directas y acciones requeridas.
 */
export function summarizeSpanishConversation(messagesInput, senderName = 'el contacto') {
  const fullText = Array.isArray(messagesInput) ? messagesInput.join('. ') : String(messagesInput || '');
  const clean = fullText.replace(/\s+/g, ' ').trim();

  if (!clean) {
    return `No hay contenido pendiente de ${senderName} para resumir.`;
  }

  if (clean.length <= 85) {
    return `${senderName} dice brevemente: ${clean}`;
  }

  // Dividir en oraciones / fragmentos significativos
  const rawClauses = clean
    .split(/(?<=[.!?¿])\s+|\n+|(?:\s+pero\s+|\s+además\s+|\s+por otro lado\s+)/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);

  const FILLER_REGEX = /^(hola+|buenos dias|buenas tardes|buenas noches|como estas|espero que estes muy bien|jaja+|oye mira|te cuento que|disculpa la molestia)\b/i;
  const ACTION_WORDS = /\b(reunion|urgente|importante|confirmar|confirma|enviar|envia|presupuesto|pago|factura|llamar|llamame|necesito|puedes|podrias|favor|entrega|cliente|proyecto|hoy|manana|hora|minutos|llegar|espero|avisa|avisame|problema|listo|firmar|aprobar)\b/i;
  const TIME_OR_MONEY = /(\b\d{1,2}(:\d{2})?\s*(am|pm|hrs|horas)\b|\$\s*\d+|\b\d+\s*(soles|dolares|usd|euros|%)\b|\b(hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b)/i;

  const scored = rawClauses.map((clause, idx) => {
    const norm = normalizeSpanish(clause);
    let score = 0;

    if (FILLER_REGEX.test(norm) && norm.split(' ').length < 9) score -= 4;
    if (clause.includes('?') || /\b(que opinas|puedes|confirmas|vas a|cuando|donde|como hacemos)\b/.test(norm)) score += 4.5;
    if (ACTION_WORDS.test(norm)) score += 3.5;
    if (TIME_OR_MONEY.test(norm)) score += 3;
    if (idx === rawClauses.length - 1) score += 1.5; // Última oración suele traer el cierre/pregunta
    if (clause.length > 25 && clause.length < 140) score += 1;

    return { clause: stripGreetingPrefix(clause), score, idx };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored
    .slice(0, 2)
    .sort((a, b) => a.idx - b.idx)
    .map((item) => item.clause.replace(/[.]+$/, ''));

  const coreSummary = top.join('; además, ');
  return `En síntesis, señor, ${senderName} indica: ${coreSummary}.`;
}

function stripGreetingPrefix(sentence) {
  return sentence
    .replace(
      /^(?:hola\s+[a-záéíóúñ]+[,!\s]*|buenos\s+d[ií]as[,!\s]*|buenas\s+tardes[,!\s]*|oye\s+mira[,!\s]*|espero\s+que\s+todo\s+bien[,!\s]*)/i,
      ''
    )
    .trim();
}

/**
 * Adapta o redacta textos aplicando el perfil de estilo aprendido del usuario.
 */
export function composeSmartReply(rawReply, styleProfile = {}, contactMeta = {}) {
  let reply = (rawReply || '').trim();
  if (!reply) return '';

  reply = reply.charAt(0).toUpperCase() + reply.slice(1);

  // Si el usuario suele usar cierres aprendidos o tono formal según el contacto
  if (contactMeta.preferredTone === 'formal' && !/[.!?]$/.test(reply)) {
    reply += '. Quedo atento.';
  } else if (!/[.!?]$/.test(reply)) {
    reply += '.';
  }

  return reply;
}

/**
 * Redactor Offline para peticiones de escritura del día a día.
 */
export function generateOfflineDraft(topic = '', styleProfile = {}) {
  const cleanTopic = topic.trim();
  const isFormal = /cliente|jefe|correo|formal|empresa|propuesta|contrato/i.test(cleanTopic) || styleProfile.formality > 0.65;

  if (isFormal) {
    return `Estimado/a: Le escribo respecto a ${cleanTopic}. Quedo a su disposición para coordinar los siguientes pasos a la brevedad. Saludos cordiales.`;
  }
  return `Hola, te escribo por lo de ${cleanTopic}. Avísame apenas puedas para coordinarlo rápido.`;
}

/**
 * Respuesta local inteligente cuando NO hay internet y el usuario hace una pregunta abierta.
 */
export function answerOfflineGeneralQuery(query = '', state = {}) {
  const norm = normalizeSpanish(query);
  const now = new Date();
  const timeStr = now.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });

  if (/\b(hora|que dia|fecha)\b/.test(norm)) {
    return `Son las ${timeStr} del ${dateStr}, señor. A su entera disposición desde sus audífonos.`;
  }

  const calcMatch = norm.match(/(\d+(?:[.,]\d+)?)\s*(mas|\+|menos|-|por|x|\*|entre|\/)\s*(\d+(?:[.,]\d+)?)/);
  if (calcMatch) {
    const a = parseFloat(calcMatch[1].replace(',', '.'));
    const op = calcMatch[2];
    const b = parseFloat(calcMatch[3].replace(',', '.'));
    let res = 0;
    if (op === 'mas' || op === '+') res = a + b;
    else if (op === 'menos' || op === '-') res = a - b;
    else if (op === 'por' || op === 'x' || op === '*') res = a * b;
    else if ((op === 'entre' || op === '/') && b !== 0) res = +(a / b).toFixed(2);
    return `El resultado es ${res}.`;
  }

  const unread = state.unreadCount || 0;
  const tasks = state.pendingTasksCount || 0;
  return `Estoy en modo local autónomo. Tienes ${unread} mensajes sin leer y ${tasks} tareas activas. Puedes pedirme leer o resumir WhatsApp, responder mensajes, guardar notas o crear recordatorios.`;
}
