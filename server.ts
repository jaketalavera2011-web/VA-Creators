import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Route: AI Content Assistant for Agency Content Ops
  app.post('/api/ai-assistant', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY environment variable is missing.'
        });
      }

      const { prompt, type, contextData } = req.body;

      const ai = new GoogleGenAI({ apiKey });

      let systemInstruction = `Eres un estratega y experto en producción de contenido viral para agencias de creadores (VA Creators Content Ops). 
Tus respuestas deben ser concisas, prácticas, creativas y enfocadas en maximizar el engagement, retención y conversión en plataformas de video corto (Instagram Reels, TikTok, OnlyFans, Fansly).
Responde siempre en español.`;

      let fullPrompt = prompt;
      if (type === 'caption') {
        fullPrompt = `Escribe 3 opciones de descripciones (captions) virales con llamadas a la acción (CTA) y emojis para un video con este concepto: "${prompt}". Contexto adicional: ${JSON.stringify(contextData || {})}`;
      } else if (type === 'ideas') {
        fullPrompt = `Genera 5 ideas de videos virales (Reels/TikToks) para la modelo "${contextData?.nombreModelo || 'la modelo'}" (Nicho: ${contextData?.nicho || 'general'}). Para cada idea incluye: Título, Hook de 3 segundos, e Instrucción de grabación.`;
      } else if (type === 'script') {
        fullPrompt = `Escribe un guión breve y detallado de 15 a 30 segundos para un video con la siguiente idea: "${prompt}". Especifica: Tomas de cámara, audio/música sugerida, y texto en pantalla.`;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: fullPrompt,
        config: {
          systemInstruction
        }
      });

      const text = response.text || 'No se pudo generar respuesta.';
      return res.json({ result: text });
    } catch (error: any) {
      console.error('Error in AI assistant route:', error);
      return res.status(500).json({
        error: error?.message || 'Error al procesar la solicitud de IA'
      });
    }
  });

  // API Route: Notion Test Connection
  app.post('/api/notion/test', async (req, res) => {
    try {
      const { apiKey, databaseId } = req.body;
      const key = apiKey || process.env.NOTION_API_KEY;
      const dbId = databaseId || process.env.NOTION_DATABASE_ID;

      if (!key) {
        return res.status(400).json({
          success: false,
          error: 'Falta el Token de Integración Secreto de Notion (ej: secret_...)'
        });
      }

      let targetUrl = 'https://api.notion.com/v1/users/me';
      let cleanDbId = '';

      if (dbId) {
        cleanDbId = dbId.replace(/-/g, '').trim();
        targetUrl = `https://api.notion.com/v1/databases/${cleanDbId}`;
      }

      const response = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${key.trim()}`,
          'Notion-Version': '2022-06-28'
        }
      });

      const data: any = await response.json();
      if (!response.ok) {
        return res.status(response.status).json({
          success: false,
          error: data.message || `Error Notion API (${response.status}): ${response.statusText}`
        });
      }

      const dbTitle = data.title?.[0]?.plain_text || 'Base de datos Notion sin título';
      return res.json({
        success: true,
        message: dbId
          ? `¡Conexión exitosa con Notion! Base de Datos: "${dbTitle}"`
          : 'Token de Integración Notion validado correctamente.',
        databaseTitle: dbTitle
      });
    } catch (error: any) {
      console.error('Notion test error:', error);
      return res.status(500).json({
        success: false,
        error: error?.message || 'Error al conectar con los servidores de Notion.'
      });
    }
  });

  // API Route: Notion Export Items to Database
  app.post('/api/notion/export', async (req, res) => {
    try {
      const { apiKey, databaseId, items } = req.body;
      const key = apiKey || process.env.NOTION_API_KEY;
      const dbId = (databaseId || process.env.NOTION_DATABASE_ID || '').replace(/-/g, '').trim();

      if (!key || !dbId) {
        return res.status(400).json({
          success: false,
          error: 'Se requiere la API Key y el Database ID de Notion.'
        });
      }

      const syncedItems: string[] = [];
      const errors: string[] = [];

      for (const item of (items || [])) {
        try {
          const itemTitle = item.titulo || item.id || 'Elemento VA Ops';

          const properties: any = {
            "Nombre": {
              title: [{ text: { content: String(itemTitle) } }]
            }
          };

          if (item.estado) {
            properties["Estado"] = { select: { name: String(item.estado) } };
          }
          if (item.modelo) {
            properties["Modelo"] = { rich_text: [{ text: { content: String(item.modelo) } }] };
          }
          if (item.prioridad) {
            properties["Prioridad"] = { select: { name: String(item.prioridad) } };
          }
          if (item.link_bruto) {
            const link = item.link_bruto.startsWith('http') ? item.link_bruto : `https://${item.link_bruto}`;
            properties["Link Bruto"] = { url: link };
          }
          if (item.link_editado) {
            const link = item.link_editado.startsWith('http') ? item.link_editado : `https://${item.link_editado}`;
            properties["Link Editado"] = { url: link };
          }
          if (item.notas || item.post_description) {
            properties["Notas"] = {
              rich_text: [{ text: { content: String(item.notas || item.post_description || '') } }]
            };
          }

          const resp = await fetch('https://api.notion.com/v1/pages', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${key.trim()}`,
              'Notion-Version': '2022-06-28',
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              parent: { database_id: dbId },
              properties
            })
          });

          if (resp.ok) {
            syncedItems.push(itemTitle);
          } else {
            const errJson: any = await resp.json();
            errors.push(`${itemTitle}: ${errJson.message || resp.statusText}`);
          }
        } catch (e: any) {
          errors.push(`Error en item: ${e.message}`);
        }
      }

      return res.json({
        success: true,
        syncedCount: syncedItems.length,
        syncedItems,
        errors
      });
    } catch (error: any) {
      console.error('Notion export error:', error);
      return res.status(500).json({
        success: false,
        error: error?.message || 'Error al exportar items a Notion.'
      });
    }
  });

  // API Route: Notion Import Items from Database
  app.post('/api/notion/import', async (req, res) => {
    try {
      const { apiKey, databaseId } = req.body;
      const key = apiKey || process.env.NOTION_API_KEY;
      const dbId = (databaseId || process.env.NOTION_DATABASE_ID || '').replace(/-/g, '').trim();

      if (!key || !dbId) {
        return res.status(400).json({
          success: false,
          error: 'Se requiere la API Key y el Database ID de Notion.'
        });
      }

      const response = await fetch(`https://api.notion.com/v1/databases/${dbId}/query`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${key.trim()}`,
          'Notion-Version': '2022-06-28',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ page_size: 100 })
      });

      const data: any = await response.json();
      if (!response.ok) {
        return res.status(response.status).json({
          success: false,
          error: data.message || 'Error al consultar la base de datos de Notion.'
        });
      }

      const importedItems = (data.results || []).map((page: any) => {
        const props = page.properties || {};
        const titleProp = props.Nombre || props.Title || props.Name || {};
        const titleText = titleProp.title?.[0]?.plain_text || 'Item de Notion';
        const estadoSelect = props.Estado?.select?.name || props.Status?.status?.name || 'Grabado';
        const modeloText = props.Modelo?.rich_text?.[0]?.plain_text || props.Modelo?.select?.name || 'General';
        const prioridadSelect = props.Prioridad?.select?.name || 'Media';
        const linkBrutoUrl = props['Link Bruto']?.url || props.Link?.url || '';
        const linkEditadoUrl = props['Link Editado']?.url || '';
        const notasText = props.Notas?.rich_text?.[0]?.plain_text || '';

        return {
          id: page.id,
          titulo: titleText,
          estado: estadoSelect,
          modelo: modeloText,
          prioridad: prioridadSelect,
          link_bruto: linkBrutoUrl,
          link_editado: linkEditadoUrl,
          notas: notasText,
          notionUrl: page.url
        };
      });

      return res.json({
        success: true,
        count: importedItems.length,
        items: importedItems
      });
    } catch (error: any) {
      console.error('Notion import error:', error);
      return res.status(500).json({
        success: false,
        error: error?.message || 'Error importando desde Notion.'
      });
    }
  });

  // API Route: Notion oEmbed for embedding gracefully inside Notion pages
  app.get('/api/notion/oembed', (req, res) => {
    res.json({
      version: '1.0',
      type: 'rich',
      title: 'VA Creators Content Ops',
      author_name: 'VA Creators',
      provider_name: 'VA Content Ops',
      provider_url: 'https://vacreators.app',
      html: `<iframe src="${req.protocol}://${req.get('host')}?embed=notion" width="100%" height="750" frameborder="0" allowfullscreen></iframe>`,
      width: 1000,
      height: 750
    });
  });

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', app: 'VA Creators Content Ops', notionSupport: true });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
