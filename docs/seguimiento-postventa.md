# Seguimiento post venta y post reparación

El bot le escribe solo a cada cliente después de una entrega:

| Tipo        | Cuándo                 | Variable del .env                 |
|-------------|------------------------|-----------------------------------|
| Reparación  | 3 días después         | `FOLLOWUP_TEMPLATE_REPARACION_3`  |
| Reparación  | 30 días después        | `FOLLOWUP_TEMPLATE_REPARACION_30` |
| Venta       | 7 días después         | `FOLLOWUP_TEMPLATE_VENTA_7`       |

Los mensajes salen a las 10:00 (hora Argentina) del día que corresponde. El envío
automático revisa cada 15 minutos y solo manda de lunes a sábado entre las 10 y las
19 hs. Si el día cae domingo, pasa al lunes. Si al cargar una entrega vieja el envío
ya debería haber salido hace más de 2 días, ese envío se marca como cancelado.

## Cómo se cargan las entregas

En el panel, pestaña **Seguimientos** (roles ADMIN y DIOS):

- **Registrar entrega**: formulario manual.
- **Importar desde Excel**: un .xlsx con las columnas `Tipo`, `Telefono`, `Nombre`,
  `Equipo`, `Fecha` (DD/MM/AAAA) y `Notas`. Con el botón "Descargar planilla modelo"
  se baja un ejemplo. Las filas repetidas (mismo teléfono, tipo, equipo y fecha) se ignoran.

Los teléfonos se pasan al formato de WhatsApp (`549` + característica + número).
Escribirlos con característica, sin 0 y sin 15 (ej. `11 2345-6789`, `351 456-7890`).

## Qué pasa cuando el cliente responde

Durante los 7 días posteriores a un envío, el bot sabe que el cliente está respondiendo
a un seguimiento. Si está conforme, agradece. Si cuenta un problema, pide detalles,
avisa que un asesor lo va a contactar y marca al cliente como urgente. En la lista de
seguimientos el estado pasa a **Respondió OK** o **Con problema**.

Mientras un seguimiento está "Con problema" no se mandan más mensajes automáticos.
Cuando se resuelve, el botón ✓ lo vuelve a activar y sigue con los envíos programados.

## Plantillas para cargar en Meta

WhatsApp solo deja mandar texto libre dentro de las 24 hs posteriores al último mensaje
del cliente. Para escribir días después hace falta una plantilla aprobada.

Crear tres plantillas en **WhatsApp Manager → Plantillas de mensajes**, idioma
**Español (ARG)** (`es_AR`), categoría **Utilidad** (Meta puede reclasificarlas como
Marketing, que cuesta más). Cada una usa dos variables en el cuerpo: `{{1}}` = nombre
del cliente y `{{2}}` = equipo o producto.

**seguimiento_reparacion_3**
> ¡Hola {{1}}! Te escribimos para saber cómo anda tu {{2}} después de la reparación. ¿Quedó todo funcionando bien? Si notás cualquier detalle, respondé este mensaje y te ayudamos.

**seguimiento_reparacion_30**
> ¡Hola {{1}}! Pasó un mes desde la reparación de tu {{2}}. ¿Sigue funcionando todo bien? Si tenés algún inconveniente, respondé este mensaje y lo vemos.

**seguimiento_venta_7**
> ¡Hola {{1}}! ¿Cómo te está yendo con tu {{2}}? Queremos saber si estás conforme con tu compra. Si tenés alguna duda o problema, respondé este mensaje y te ayudamos.

Cuando estén aprobadas, poner los nombres en el `.env` y reiniciar:

```
FOLLOWUP_TEMPLATE_LANG=es_AR
FOLLOWUP_TEMPLATE_REPARACION_3=seguimiento_reparacion_3
FOLLOWUP_TEMPLATE_REPARACION_30=seguimiento_reparacion_30
FOLLOWUP_TEMPLATE_VENTA_7=seguimiento_venta_7
```

Si se cambia el texto en Meta, actualizar también `FOLLOW_UP_PLAN` en
`src/services/followUpService.ts`: ese texto es el que se guarda en el historial del chat.

## Puesta en marcha

1. `npm install` (corre `prisma generate` con las tablas nuevas).
2. `npm run build`.
3. Reiniciar el proceso. Las tablas `FollowUp` y `FollowUpStep` se crean solas al arrancar.
