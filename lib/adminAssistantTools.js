// ============================================
// Admin Assistant Tools - Catálogo de Acciones
// ============================================

import { supabase } from './supabase'
import { DIET_TEMPLATE } from './dietTemplate'
import { normalizeDietData } from './dietSaveData'

// Definición de todas las herramientas disponibles para el asistente
export const TOOLS_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "find_member",
      description: "Buscar un socio/miembro por nombre o email. Usa esto cuando el admin mencione un nombre de socio.",
      parameters: {
        type: "object",
        properties: {
          search: {
            type: "string",
            description: "Nombre o email del socio a buscar"
          }
        },
        required: ["search"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_member_summary",
      description: "Obtener resumen completo de un socio: su entrenador, dieta, rutina, peso, checkins, etc.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          }
        },
        required: ["member_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "apply_full_member_plan",
      description: "Asignar PLANTILLAS GENÉRICAS (dieta y rutina estándar del gimnasio, NO personalizadas) según el objetivo. Úsala SOLO si el admin pide expresamente una plantilla genérica o plan estándar. Para un plan personalizado (lo normal, sobre todo con socios que tienen cuestionario) usa generate_ai_diet_from_recipes + generate_member_routine en el mismo turno.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          goal: {
            type: "string",
            enum: ["fat_loss", "maintain", "muscle_gain"],
            description: "Objetivo: fat_loss (pérdida de grasa), maintain (mantener), muscle_gain (ganar músculo)"
          },
          weight_kg: {
            type: "number",
            description: "Peso del socio en kg (opcional, se usa el último registrado si no se proporciona)"
          }
        },
        required: ["member_id", "goal"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "assign_trainer_to_member",
      description: "Asignar un entrenador a un socio",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          trainer_id: {
            type: "string",
            description: "UUID del entrenador"
          }
        },
        required: ["member_id", "trainer_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "create_invitation_code",
      description: "Crear un código de invitación para que nuevos socios se registren con un entrenador específico",
      parameters: {
        type: "object",
        properties: {
          trainer_id: {
            type: "string",
            description: "UUID del entrenador al que se asignarán los nuevos socios"
          },
          max_uses: {
            type: "integer",
            description: "Número máximo de usos del código (por defecto 10)"
          },
          expire_days: {
            type: "integer",
            description: "Días hasta que expire el código (por defecto 30)"
          }
        },
        required: ["trainer_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "create_notice",
      description: "Crear y enviar un aviso/notificación. Puede ser para todos los socios o para uno específico.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Título del aviso"
          },
          message: {
            type: "string",
            description: "Contenido del mensaje"
          },
          priority: {
            type: "string",
            enum: ["low", "normal", "high"],
            description: "Prioridad del aviso"
          },
          member_id: {
            type: "string",
            description: "UUID del socio específico (si es null, va para todos)"
          }
        },
        required: ["title", "message"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "hide_post",
      description: "Ocultar/moderar un post del feed social",
      parameters: {
        type: "object",
        properties: {
          post_id: {
            type: "string",
            description: "UUID del post a ocultar"
          }
        },
        required: ["post_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_gym_dashboard",
      description: "Obtener resumen general del gimnasio: total socios, entrenadores, altas del mes, checkins, etc.",
      parameters: {
        type: "object",
        properties: {}
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_trainers",
      description: "Listar todos los entrenadores disponibles con su número de socios asignados",
      parameters: {
        type: "object",
        properties: {}
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_recent_posts",
      description: "Listar los posts más recientes del feed para moderación",
      parameters: {
        type: "object",
        properties: {
          limit: {
            type: "integer",
            description: "Número de posts a mostrar (por defecto 5)"
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "generate_diet_plan",
      description: "Muestra SOLO un resumen rápido de macros totales y su distribución por comida (tabla de calorías/proteína/carbos/grasas), SIN alimentos concretos ni opciones de comida. Úsalo ÚNICAMENTE cuando el admin pida explícitamente 'ver los macros', 'calcular los macros' o 'resumen nutricional'. Para generar una dieta real con comidas y opciones usa generate_ai_diet_from_recipes.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          goal: {
            type: "string",
            enum: ["fat_loss", "maintain", "muscle_gain"],
            description: "Objetivo: fat_loss, maintain, muscle_gain"
          },
          weight_kg: {
            type: "number",
            description: "Peso del socio en kg"
          }
        },
        required: ["member_id", "goal"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "assign_workout_to_member",
      description: "Asignar una rutina de entrenamiento a un socio. Primero lista las rutinas disponibles si no se especifica. Un socio puede tener a la vez una rutina 'principal' y otra 'alternativa' (p.ej. para días sin tiempo o vacaciones); por defecto se asigna como principal.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          workout_id: {
            type: "string",
            description: "UUID de la rutina a asignar"
          },
          routine_slot: {
            type: "string",
            enum: ["principal", "alternativa"],
            description: "Qué rutina del socio sustituye: 'principal' (por defecto) o 'alternativa' (días sin tiempo, vacaciones, etc.)"
          }
        },
        required: ["member_id", "workout_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_workouts",
      description: "Listar todas las rutinas de entrenamiento disponibles",
      parameters: {
        type: "object",
        properties: {}
      }
    }
  },
  {
    type: "function",
    function: {
      name: "unhide_post",
      description: "Restaurar/mostrar un post que había sido ocultado",
      parameters: {
        type: "object",
        properties: {
          post_id: {
            type: "string",
            description: "UUID del post a mostrar"
          }
        },
        required: ["post_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_member_activity",
      description: "Ver la actividad física de un socio: pasos, distancia, calorías quemadas de los últimos días",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          days: {
            type: "integer",
            description: "Número de días a consultar (por defecto 7)"
          }
        },
        required: ["member_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "update_member_macros",
      description: "Actualizar los macros diarios de un socio (calorías, proteína, carbohidratos, grasas)",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          calories: {
            type: "integer",
            description: "Calorías diarias"
          },
          protein_g: {
            type: "integer",
            description: "Gramos de proteína"
          },
          carbs_g: {
            type: "integer",
            description: "Gramos de carbohidratos"
          },
          fat_g: {
            type: "integer",
            description: "Gramos de grasa"
          }
        },
        required: ["member_id", "calories", "protein_g", "carbs_g", "fat_g"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_members",
      description: "Listar todos los socios del gimnasio con información básica",
      parameters: {
        type: "object",
        properties: {
          limit: {
            type: "integer",
            description: "Número máximo de socios a mostrar (por defecto 20)"
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "generate_ai_diet_from_recipes",
      description: "Generar una dieta COMPLETA nueva, desde cero, con alimentos reales para un socio usando el SISTEMA NL ELITE. Produce comidas detalladas con 4 opciones intercambiables por toma (desayuno, comida, merienda, cena) con ingredientes y pesos exactos en gramos. Lee automáticamente el formulario de onboarding del socio (restricciones, preferencias, horario, objetivo). Úsalo cuando el admin pida 'genera una dieta', 'hazle una dieta', 'crea un plan nutricional' o similar. IMPORTANTE: para AJUSTAR una dieta que ya le enseñaste (bájale las calorías, quita un alimento, cambia una opción...) NO uses esta herramienta — usa refine_ai_diet, que edita la dieta real en vez de inventar una completamente nueva. Devuelve un preview; usa save_ai_diet para guardarla y asignarla.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio al que se va a asignar la dieta"
          },
          prompt: {
            type: "string",
            description: "Instrucciones adicionales del preparador en lenguaje natural: restricciones, preferencias, contexto extra. Ejemplo: 'sin lácteos, le encanta el pollo, trabaja de noche'"
          },
          goal: {
            type: "string",
            enum: ["fat_loss", "maintain", "muscle_gain"],
            description: "Objetivo: fat_loss (bajar grasa), maintain (mantener), muscle_gain (ganar músculo)"
          },
          exclude_ingredients: {
            type: "string",
            description: "Ingredientes a excluir separados por comas (alergias, intolerancias, aversiones)"
          },
          preferences: {
            type: "string",
            description: "Preferencias alimenticias del socio (omnívoro, vegetariano, etc.)"
          },
          target_calories: {
            type: "number",
            description: "IMPORTANTE: si el admin da una cifra de calorías concreta o aproximada (ej. 'ponle unas 2800 kcal', 'bájale a 2500', 'súbele 200 kcal' sobre una dieta previa de la que conoces el total), calcula el número resultante y pásalo aquí. Sin este campo, las calorías SIEMPRE se recalculan con la fórmula estándar del objetivo (TDEE ±%) y CUALQUIER cifra concreta que haya pedido el admin se ignora — no lo dejes en manos del cálculo estándar cuando el admin ya dio un número."
          }
        },
        required: ["member_id", "goal", "prompt"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "refine_ai_diet",
      description: "Aplicar un AJUSTE PUNTUAL sobre una dieta que ya generaste/enseñaste (quitar/cambiar un alimento, subir o bajar calorías, sustituir una opción, etc.), conservando el resto EXACTAMENTE igual. Úsala en vez de generate_ai_diet_from_recipes para cualquier corrección — inventar una dieta nueva de cero cuando solo se pide un cambio puntual hace que cambien alimentos y comidas que nadie pidió tocar. Necesitas el contenido EXACTO de la dieta actual: solo lo tienes si generate_ai_diet_from_recipes (o una corrección anterior) te lo devolvió DENTRO de este mismo turno, o si el mensaje del admin viene precedido de un bloque [CONTEXTO INTERNO DEL SISTEMA] con la última dieta de ese socio — en ese caso pasa ese contenido tal cual en current_diet_content. Si no tienes ninguno de los dos, NO inventes el contenido: usa generate_ai_diet_from_recipes de nuevo con el prompt describiendo la dieta completa que quieres.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          current_diet_content: {
            type: "string",
            description: "Contenido EXACTO (texto completo) de la dieta actual, tal cual la devolvió generate_ai_diet_from_recipes/refine_ai_diet o el bloque de contexto interno. NO lo resumas ni lo reescribas."
          },
          current_calories: { type: "number", description: "Calorías totales actuales de la dieta" },
          current_protein_g: { type: "number", description: "Proteína actual en gramos" },
          current_carbs_g: { type: "number", description: "Carbohidratos actuales en gramos" },
          current_fat_g: { type: "number", description: "Grasa actual en gramos" },
          correction: {
            type: "string",
            description: "Instrucción del admin en lenguaje natural describiendo el ajuste (ej. 'quita el salmón de la cena, no le gusta', 'bájale unas 200 kcal', 'cambia la opción 2 del desayuno por algo con avena')"
          }
        },
        required: ["member_id", "current_diet_content", "correction"]
      }
    }
  },
  {
      type: "function",
      function: {
        name: "save_ai_diet",
        description: "Guardar y asignar al socio la dieta que el admin acaba de revisar (generada, ajustada o importada). Crea la plantilla con el contenido completo y la asigna. Usa esto cuando el admin diga 'asígnala', 'guárdala' o 'confirmar'. Si la dieta es la del bloque [CONTEXTO INTERNO DEL SISTEMA] o la que acaba de devolver una herramienta en este mismo turno, NO vuelvas a escribir su texto: pasa diet_data = { \"from_context\": true } y el sistema adjunta el contenido exacto que vio el admin (más rápido y sin riesgo de perder líneas).",
        parameters: {
          type: "object",
          properties: {
            member_id: {
              type: "string",
              description: "UUID del socio"
            },
            diet_data: {
              type: "object",
              description: "La dieta a guardar. O bien { from_context: true } (la dieta del contexto interno o de este turno para ese socio, sin copiar el texto), o bien el objeto diet_data tal cual lo devolvió la herramienta: fullDietContent + macros.",
              properties: {
                from_context: {
                  type: "boolean",
                  description: "true = guardar la dieta exacta del bloque de contexto interno o del resultado de herramienta de este turno para ese socio. No hace falta mandar nada más."
                },
                fullDietContent: {
                  type: "string",
                  description: "Texto COMPLETO y exacto de la dieta (solo si no usas from_context). Nunca resumido ni reescrito."
                },
                macros: {
                  type: "object",
                  description: "Macros diarios de esa dieta",
                  properties: {
                    calories: { type: "number" },
                    protein_g: { type: "number" },
                    carbs_g: { type: "number" },
                    fat_g: { type: "number" }
                  }
                },
                member_name: { type: "string", description: "Nombre del socio" },
                tipo_dieta: { type: "string", description: "Tipo de dieta, si lo devolvió la herramienta" }
              }
            }
          },
          required: ["member_id", "diet_data"]
        }
      }
    },
  {
    type: "function",
    function: {
      name: "get_member_diet",
      description: "Cargar la dieta que el socio tiene asignada AHORA MISMO (la real, de la base de datos): contenido completo y macros. Úsala SIEMPRE que el admin pida un ajuste sobre la dieta actual de un socio ('quítale el salmón', 'bájale 200 kcal', 'cambia la opción 2 de la cena'...) y no tengas ya su contenido en este turno ni en el contexto interno. Después pasa el fullDietContent y los macros devueltos a refine_ai_diet como current_diet_content / current_calories / etc. y, cuando el admin confirme, save_ai_diet. Es de solo lectura.",
      parameters: {
        type: "object",
        properties: {
          member_id: { type: "string", description: "UUID del socio" }
        },
        required: ["member_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "generate_member_routine",
      description: "Generar una rutina de entrenamiento PERSONALIZADA para un socio usando IA. Tiene en cuenta automáticamente el formulario de onboarding del socio (objetivo, lesiones, restricciones, sexo) y el catálogo oficial de ejercicios del gimnasio. Es solo una previsualización: NO la guarda ni la asigna; eso lo hace save_member_routine después de la confirmación del admin. Sé lo más específico posible con los parámetros: usa el objetivo y nivel del onboarding cuando estén disponibles.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          goal: {
            type: "string",
            description: "Objetivo de la rutina en lenguaje natural: 'hipertrofia', 'fuerza', 'definición', 'pérdida de grasa', 'resistencia', etc."
          },
          days_per_week: {
            type: "integer",
            description: "Días de entrenamiento por semana (1-7). Por defecto 4 si el admin no lo especifica."
          },
          level: {
            type: "string",
            enum: ["principiante", "intermedio", "avanzado"],
            description: "Nivel del socio. Por defecto 'intermedio'."
          },
          session_duration_min: {
            type: "integer",
            description: "Duración aproximada de cada sesión en minutos. Por defecto 60."
          },
          notes: {
            type: "string",
            description: "Indicaciones adicionales del admin (lesiones extra, énfasis en grupos musculares, etc.)"
          },
          allow_supersets: {
            type: "boolean",
            description: "Permitir bi-series / tri-series. Por defecto true."
          },
          equipment: {
            type: "array",
            items: { type: "string" },
            description: "Equipamiento disponible. Vacío = todo el catálogo."
          }
        },
        required: ["member_id", "goal"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "save_member_routine",
      description: "Guardar la rutina generada por IA como plantilla y ASIGNARLA al socio. Usa esto SOLO cuando el admin confirme con 'asígnala', 'guárdala', 'confirmar', 'dale', etc. Un socio puede tener a la vez una rutina 'principal' y otra 'alternativa' (días sin tiempo, vacaciones); por defecto se asigna como principal.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          trainer_id: {
            type: "string",
            description: "UUID del entrenador propietario de la plantilla (opcional)"
          },
          routine_data: {
            type: "object",
            description: "Objeto JSON completo de la rutina devuelto por generate_member_routine (incluye routine_name, days, etc.)"
          },
          routine_slot: {
            type: "string",
            enum: ["principal", "alternativa"],
            description: "Qué rutina del socio sustituye: 'principal' (por defecto) o 'alternativa'"
          }
        },
        required: ["member_id", "routine_data"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "import_routine_from_text",
      description: "El entrenador PEGA una rutina completa escrita a mano (texto libre, con días, ejercicios, series y reps) y quiere metérsela a un socio tal cual. Convierte ese texto al formato de rutina de la app SIN cambiar ejercicios ni cifras y devuelve un preview (routine_data). Úsala cuando el mensaje del admin contenga una rutina entera pegada ('mete esta rutina a X:', 'esta es la rutina de X', seguido de días y ejercicios). NO uses generate_member_routine para eso: eso inventaría una rutina distinta. Después, cuando el admin confirme, save_member_routine con el routine_data devuelto. Es de solo lectura.",
      parameters: {
        type: "object",
        properties: {
          member_id: { type: "string", description: "UUID del socio (de find_member)" },
          text: { type: "string", description: "El texto COMPLETO de la rutina tal cual lo pegó el admin, sin resumir ni recortar." },
          routine_name: { type: "string", description: "Nombre para la rutina si el admin lo dice. Opcional." },
          routine_slot: { type: "string", enum: ["principal", "alternativa"], description: "Solo informativo para el admin; por defecto principal." }
        },
        required: ["member_id", "text"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "import_diet_from_text",
      description: "El entrenador PEGA una dieta completa escrita a mano (comidas con opciones, alimentos y gramos) y quiere asignársela a un socio tal cual. Convierte ese texto al formato de dieta de la app SIN cambiar alimentos ni cantidades y devuelve un preview (diet_data). Úsala cuando el mensaje del admin contenga una dieta entera pegada ('ponle esta dieta a X:', seguido de desayuno/comida/cena con opciones). NO uses generate_ai_diet_from_recipes para eso: eso inventaría una dieta distinta. Después, cuando el admin confirme, save_ai_diet con el diet_data devuelto. Es de solo lectura.",
      parameters: {
        type: "object",
        properties: {
          member_id: { type: "string", description: "UUID del socio (de find_member)" },
          text: { type: "string", description: "El texto COMPLETO de la dieta tal cual lo pegó el admin, sin resumir ni recortar." },
          calories: { type: "number", description: "Calorías totales si el admin las indica aparte. Opcional." },
          protein_g: { type: "number" },
          carbs_g: { type: "number" },
          fat_g: { type: "number" }
        },
        required: ["member_id", "text"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_member_routine",
      description: "Cargar la rutina que el socio tiene asignada AHORA MISMO (la real, de la base de datos) en el mismo formato routine_data que usan las herramientas de edición. Úsala SIEMPRE que el admin pida tocar la rutina actual de un socio sin regenerarla ('añádele X a su rutina', 'quítale Y', 'cambia las series de Z', 'mete hip thrust como último ejercicio del día 3'...) y no tengas ya su routine_data en este turno ni en el contexto interno. Después aplica add/swap/remove/modify_routine_exercise sobre el routine_data devuelto y, cuando el admin confirme, save_member_routine. Es de solo lectura.",
      parameters: {
        type: "object",
        properties: {
          member_id: { type: "string", description: "UUID del socio" },
          routine_slot: {
            type: "string",
            enum: ["principal", "alternativa"],
            description: "Qué rutina cargar: 'principal' (por defecto) o 'alternativa'"
          }
        },
        required: ["member_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "search_exercise_catalog",
      description: "Buscar ejercicios reales del catálogo oficial del gimnasio por nombre parcial o grupo muscular. ÚSALA SIEMPRE antes de swap_routine_exercise / add_routine_exercise cuando no estés 100% seguro del nombre EXACTO tal cual está en el catálogo — un nombre que 'suena bien' pero no coincide literalmente (ej. 'Curl predicador' en vez de 'Curl en banco predicador') hace que esas herramientas fallen. Devuelve hasta 10 coincidencias con su nombre exacto.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Término de búsqueda: nombre o parte del nombre del ejercicio (ej: 'curl', 'press banca')" },
          muscle_group: { type: "string", description: "Grupo muscular para filtrar/explorar (ej: 'bíceps', 'pecho', 'espalda'). Opcional, se puede combinar con query o usar solo." }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "swap_routine_exercise",
      description: "Sustituir un ejercicio del preview de la rutina por otro del catálogo oficial. Úsalo cuando el admin diga 'cambia X por Y', 'sustituye X por Y'. Devuelve la rutina actualizada (NO la guarda).",
      parameters: {
        type: "object",
        properties: {
          routine_data: { type: "object", description: "Rutina actual devuelta por generate_member_routine" },
          day_index: { type: "integer", description: "Día a editar (1-based, ej: 1, 2, 3...)" },
          exercise_name_to_replace: { type: "string", description: "Nombre o trozo del nombre del ejercicio que se quiere quitar" },
          new_exercise_name: { type: "string", description: "Nombre del ejercicio que lo sustituye (debe estar en el catálogo)" }
        },
        required: ["routine_data", "day_index", "exercise_name_to_replace", "new_exercise_name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remove_routine_exercise",
      description: "Eliminar un ejercicio del preview de la rutina. Úsalo cuando el admin diga 'quita X', 'elimina X', 'borra X'. Devuelve la rutina actualizada (NO la guarda).",
      parameters: {
        type: "object",
        properties: {
          routine_data: { type: "object" },
          day_index: { type: "integer", description: "Día (1-based)" },
          exercise_name: { type: "string", description: "Nombre del ejercicio a quitar" }
        },
        required: ["routine_data", "day_index", "exercise_name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "add_routine_exercise",
      description: "Añadir un ejercicio del catálogo a un día del preview. Úsalo cuando el admin diga 'añade X', 'mete X', 'pon X el día N'. Devuelve la rutina actualizada (NO la guarda).",
      parameters: {
        type: "object",
        properties: {
          routine_data: { type: "object" },
          day_index: { type: "integer", description: "Día (1-based)" },
          exercise_name: { type: "string", description: "Nombre del ejercicio (debe existir en el catálogo)" },
          sets: { type: "integer", description: "Series (por defecto las del catálogo)" },
          reps: { type: "string", description: "Repeticiones (por defecto las del catálogo, ej: '8-10' o una pirámide '12-10-8-6')" },
          rest_seconds: { type: "integer", description: "Descanso en segundos (por defecto el del catálogo)" },
          notes: { type: "string", description: "Indicación técnica que el socio verá junto al ejercicio (ej: 'parada de 1s apretando arriba', 'tempo 3-1-1'). Opcional." }
        },
        required: ["routine_data", "day_index", "exercise_name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "modify_routine_exercise",
      description: "Cambiar series, repeticiones o descanso de un ejercicio existente en el preview. Úsalo cuando el admin diga 'cambia las series de X a 4', 'pon 12 reps en X', 'sube el descanso de X a 120s'. Devuelve la rutina actualizada (NO la guarda).",
      parameters: {
        type: "object",
        properties: {
          routine_data: { type: "object" },
          day_index: { type: "integer" },
          exercise_name: { type: "string" },
          sets: { type: "integer" },
          reps: { type: "string" },
          rest_seconds: { type: "integer" },
          notes: { type: "string", description: "Indicación técnica que el socio verá junto al ejercicio (sustituye la anterior). Opcional." }
        },
        required: ["routine_data", "day_index", "exercise_name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "modify_routine_day",
      description: "Cambiar series, repeticiones y/o descanso de TODOS los ejercicios de un día completo del preview. Úsalo cuando el admin diga 'el día 4 que sea de fuerza', 'que el día 2 tenga menos reps y más peso', 'sube las series del día 1 a 4'. Devuelve la rutina actualizada (NO la guarda). Si el admin quiere cambiar a un objetivo concreto (ej: 'fuerza' o 'hipertrofia'), usa tú los rangos correspondientes (fuerza: 4-5 series, 4-6 reps, 120-180s; hipertrofia: 3-4 series, 8-12 reps, 60-90s; definición: 3-4 series, 10-15 reps, 45-60s; resistencia: 2-3 series, 15-20 reps, 30-45s).",
      parameters: {
        type: "object",
        properties: {
          routine_data: { type: "object" },
          day_index: { type: "integer", description: "Día (1-based) que se quiere modificar" },
          sets: { type: "integer", description: "Series a aplicar a TODOS los ejercicios del día (opcional)" },
          reps: { type: "string", description: "Reps a aplicar a TODOS los ejercicios del día, ej: '4-6', '8-12' (opcional)" },
          rest_seconds: { type: "integer", description: "Descanso en segundos para TODOS los ejercicios del día (opcional)" }
        },
        required: ["routine_data", "day_index"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "add_food_aversion",
      description: "Añadir una aversión/restricción permanente de un alimento a un socio. Las aversiones se ACUMULAN en memoria — una vez añadidas, siempre aparecerán en las dietas generadas de ese socio. Úsalo cuando el admin diga 'a este socio no le gusta X', 'excluye Y', 'tiene aversión a Z'.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          food_name: {
            type: "string",
            description: "Nombre del alimento a excluir (ej: 'tofu', 'brócoli', 'café')"
          },
          reason: {
            type: "string",
            description: "Motivo opcional (ej: 'alergia', 'intolerancias', 'no le gusta')"
          }
        },
        required: ["member_id", "food_name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_food_aversions",
      description: "Ver todas las aversiones/restricciones permanentes registradas de un socio. Muestra qué alimentos están excluidos de sus dietas.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          }
        },
        required: ["member_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remove_food_aversion",
      description: "Eliminar UNA aversión de alimento específica de un socio (si el admin se equivocó al registrarla). Esto NO afecta otras aversiones del mismo socio.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          food_name: {
            type: "string",
            description: "Nombre exacto del alimento a desexcluir"
          }
        },
        required: ["member_id", "food_name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "add_member_note",
      description: "Guardar un dato duradero sobre UN socio en concreto que NO sea una aversión de alimento (para eso usa add_food_aversion). Se ACUMULA en memoria y se usará automáticamente cada vez que se le genere una rutina o dieta a ese socio, sin que el admin tenga que repetirlo. Úsalo cuando el admin diga algo permanente sobre un socio: lesiones o molestias ('hombro sensible al hacer press'), preferencias de ejercicios ('prefiere barra recta en curl'), o cualquier otra cosa que deba tenerse en cuenta siempre a partir de ahora con ese socio.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          note: {
            type: "string",
            description: "La nota, breve y concreta (ej: 'Hombro sensible al hacer press, evitar press militar con barra')"
          }
        },
        required: ["member_id", "note"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_member_notes",
      description: "Ver todas las notas duraderas guardadas de un socio (memoria del asistente sobre ese socio, aparte de sus aversiones de alimentos).",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          }
        },
        required: ["member_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remove_member_note",
      description: "Eliminar UNA nota específica de un socio (si el admin se equivocó o ya no aplica). Busca por coincidencia parcial del texto.",
      parameters: {
        type: "object",
        properties: {
          member_id: {
            type: "string",
            description: "UUID del socio"
          },
          note_text: {
            type: "string",
            description: "Texto (parcial o completo) de la nota a eliminar"
          }
        },
        required: ["member_id", "note_text"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remember_admin_preference",
      description: "Guardar una preferencia GENERAL de cómo el admin quiere que se trabaje, NO ligada a un socio concreto (para eso usa add_member_note). Se aplicará automáticamente en TODAS las futuras generaciones de rutinas y dietas de CUALQUIER socio. Úsalo cuando el admin exprese una forma de trabajar recurrente: agrupaciones musculares que prefiere, terminología de ejercicios que usa siempre (ej: 'barra recta' para bíceps y tríceps), formato de resúmenes, o cualquier patrón que quiera que se respete siempre, o cuando diga explícitamente 'recuerda que...' / 'acuérdate de que...'.",
      parameters: {
        type: "object",
        properties: {
          note: {
            type: "string",
            description: "La preferencia, breve y concreta (ej: 'Para el día de empuje, agrupar hombro con tríceps aunque el socio sea hombre')"
          }
        },
        required: ["note"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_admin_preferences",
      description: "Ver todas las preferencias generales de trabajo guardadas (memoria del asistente sobre cómo le gusta trabajar al admin, aplicable a todos los socios).",
      parameters: {
        type: "object",
        properties: {}
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remove_admin_preference",
      description: "Eliminar UNA preferencia general específica (si el admin se equivocó o ya no aplica). Busca por coincidencia parcial del texto.",
      parameters: {
        type: "object",
        properties: {
          note_text: {
            type: "string",
            description: "Texto (parcial o completo) de la preferencia a eliminar"
          }
        },
        required: ["note_text"]
      }
    }
  }
  ]

// Helper para obtener el cliente correcto (autenticado si está disponible)
const getSupabaseClient = (params) => params?._supabaseClient || supabase

// Dispara la generación del plan de recetas justo al asignar una dieta,
// en segundo plano (no bloquea la respuesta de la herramienta al admin).
function triggerRecipePlanGeneration(memberId, dietId, adminToken) {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL
  if (!baseUrl || !memberId || !dietId || !adminToken) return
  fetch(`${baseUrl}/api/generate-recipe-plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ memberId, dietId, trainerId: null })
  }).catch(e => console.warn('Recipe plan generation failed:', e.message))
}

// Ejecutores de cada herramienta
export const toolExecutors = {
  async search_exercise_catalog(params) {
    const { query, muscle_group } = params
    const client = getSupabaseClient(params)
    let q = client
      .from('exercises')
      .select('name, name_aliases, muscle_primary, default_sets, default_reps, default_rest_seconds')
      .eq('is_global', true)
      .order('name')
    if (muscle_group) q = q.ilike('muscle_primary', `%${muscle_group}%`)
    const { data, error } = await q
    if (error) throw new Error(`Error consultando catálogo: ${error.message}`)

    // El nombre "oficial" del catálogo no siempre coincide con cómo lo pide
    // el admin (p.ej. "sentadilla hack" en vez de "hack squat"), así que
    // también se compara contra los alias conocidos (name_aliases), no solo
    // contra el nombre exacto.
    const needle = (query || '').trim().toLowerCase()
    const matches = needle
      ? (data || []).filter(e =>
          e.name.toLowerCase().includes(needle) ||
          (e.name_aliases || []).some(a => a.toLowerCase().includes(needle))
        )
      : (data || [])
    const results = matches.slice(0, 10).map(({ name, muscle_primary, default_sets, default_reps, default_rest_seconds }) =>
      ({ name, muscle_primary, default_sets, default_reps, default_rest_seconds }))

    return {
      success: true,
      exercises: results,
      count: results.length,
      message: results.length ? `Encontré ${results.length} ejercicio(s)` : 'Ningún ejercicio del catálogo coincide con esa búsqueda — prueba con otro término o grupo muscular.'
    }
  },

  async find_member(params) {
    const { search, _supabaseClient } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_find_member', { p_search: search })
    if (error) throw new Error(error.message)
    return {
      success: true,
      members: data || [],
      count: data?.length || 0,
      message: data?.length ? `Encontré ${data.length} socio(s)` : 'No encontré ningún socio con ese nombre'
    }
  },

  async get_member_summary(params) {
    const { member_id } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_get_member_summary', { p_member_id: member_id })
    if (error) throw new Error(error.message)
    return { success: true, summary: data }
  },

  async apply_full_member_plan(params) {
    const { member_id, goal, weight_kg } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_apply_full_member_plan', {
      p_member_id: member_id,
      p_goal: goal,
      p_weight_kg: weight_kg || null
    })
    if (error) throw new Error(error.message)

    // La dieta se asigna dentro del RPC; generamos el plan de recetas
    // acorde a sus macros en el mismo momento, igual que en MemberDetailPanel.
    if (data?.diet_id) {
      triggerRecipePlanGeneration(member_id, data.diet_id, params._adminToken)
    }

    return { success: true, result: data }
  },

  async assign_trainer_to_member(params) {
    const { member_id, trainer_id } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_assign_trainer_to_member', {
      p_member_id: member_id,
      p_trainer_id: trainer_id
    })
    if (error) throw new Error(error.message)
    return { success: true, result: data }
  },

  async create_invitation_code(params) {
    const { trainer_id, max_uses = 10, expire_days = 30 } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_create_invitation_code', {
      p_trainer_id: trainer_id,
      p_max_uses: max_uses,
      p_expire_days: expire_days
    })
    if (error) throw new Error(error.message)
    return { success: true, result: data }
  },

  async create_notice(params) {
    const { title, message, priority = 'normal', member_id = null } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_create_notice', {
      p_title: title,
      p_message: message,
      p_priority: priority,
      p_member_id: member_id
    })
    if (error) throw new Error(error.message)
    return { success: true, result: data }
  },

  async hide_post(params) {
    const { post_id } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_hide_post', { p_post_id: post_id })
    if (error) throw new Error(error.message)
    return { success: true, result: data }
  },

  async get_gym_dashboard(params) {
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_get_gym_dashboard')
    if (error) throw new Error(error.message)
    return { success: true, dashboard: data }
  },

  async list_trainers(params) {
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_list_trainers')
    if (error) throw new Error(error.message)
    return { success: true, trainers: data || [] }
  },

  async list_recent_posts(params) {
    const { limit = 5 } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client
      .from('feed_posts')
      .select('id, content, created_at, is_hidden, author:profiles!feed_posts_author_id_fkey(name)')
      .order('created_at', { ascending: false })
      .limit(limit)
    
    if (error) throw new Error(error.message)
    return { success: true, posts: data || [] }
  },

  async generate_diet_plan(params) {
    const { member_id, goal, weight_kg } = params
    const client = getSupabaseClient(params)
    // Obtener datos del socio
    const { data: profile } = await client
      .from('profiles')
      .select('name, weight_kg, height_cm, birth_date, sex')
      .eq('id', member_id)
      .single()
    
    const weight = weight_kg || profile?.weight_kg || 70
    const height = profile?.height_cm || 170
    const sex = profile?.sex || 'male'
    
    // Calcular edad si hay fecha de nacimiento
    let age = 30
    if (profile?.birth_date) {
      const birth = new Date(profile.birth_date)
      const today = new Date()
      age = today.getFullYear() - birth.getFullYear()
    }
    
    // Calcular BMR usando Harris-Benedict
    let bmr
    if (sex === 'female') {
      bmr = 447.593 + (9.247 * weight) + (3.098 * height) - (4.330 * age)
    } else {
      bmr = 88.362 + (13.397 * weight) + (4.799 * height) - (5.677 * age)
    }
    
    // TDEE con factor de actividad moderado (1.55)
    const tdee = Math.round(bmr * 1.55)
    let calories, multiplier
    
    switch(goal) {
      case 'fat_loss':
        multiplier = 0.85 // -15%
        break
      case 'muscle_gain':
        multiplier = 1.15 // +15%
        break
      default:
        multiplier = 1.0 // mantenimiento
    }
    
    calories = Math.round(tdee * multiplier)
    const proteinFactor = (goal === 'muscle_gain') ? 2.4 : 2.2
    const protein_g = Math.round(weight * proteinFactor) // 2.2-2.4g por kg
    const fat_g = Math.round(weight * 0.9) // 0.9g por kg
    const carbs_g = Math.round((calories - (protein_g * 4) - (fat_g * 9)) / 4)
    
    const goalNames = {
      fat_loss: 'Pérdida de grasa',
      maintain: 'Mantenimiento',
      muscle_gain: 'Ganancia muscular'
    }
    
    // Calcular creatina según peso
    const creatine_g = Math.round(weight / 10)
    
    const macros = { calories, protein_g, carbs_g, fat_g }
    
    // Usar la plantilla oficial del gimnasio
    const dietPlan = DIET_TEMPLATE.generateFullDiet(macros, `
**Objetivo:** ${goalNames[goal]}
**Creatina diaria:** ${creatine_g}g (basado en tu peso)

### Distribución sugerida de macros por comida:

| Comida | Calorías | Proteína | Carbos | Grasas |
|--------|----------|----------|--------|--------|
| Desayuno | ${Math.round(calories * 0.25)} | ${Math.round(protein_g * 0.25)}g | ${Math.round(carbs_g * 0.25)}g | ${Math.round(fat_g * 0.25)}g |
| Media Mañana | ${Math.round(calories * 0.15)} | ${Math.round(protein_g * 0.15)}g | ${Math.round(carbs_g * 0.15)}g | ${Math.round(fat_g * 0.15)}g |
| Almuerzo | ${Math.round(calories * 0.30)} | ${Math.round(protein_g * 0.30)}g | ${Math.round(carbs_g * 0.30)}g | ${Math.round(fat_g * 0.30)}g |
| Merienda | ${Math.round(calories * 0.10)} | ${Math.round(protein_g * 0.10)}g | ${Math.round(carbs_g * 0.10)}g | ${Math.round(fat_g * 0.10)}g |
| Cena | ${Math.round(calories * 0.20)} | ${Math.round(protein_g * 0.20)}g | ${Math.round(carbs_g * 0.20)}g | ${Math.round(fat_g * 0.20)}g |
`)
    
    return { 
      success: true, 
      diet_plan: dietPlan,
      macros,
      member_name: profile?.name,
      goal: goalNames[goal],
      profile_data: { weight, height, age, sex }
    }
  },

  // Nuevas herramientas
  async assign_workout_to_member(params) {
    const { member_id, workout_id, routine_slot = 'principal' } = params
    const client = getSupabaseClient(params)
    const { error } = await client
      .from('member_workouts')
      .upsert({
        member_id,
        workout_template_id: workout_id,
        routine_slot,
        assigned_at: new Date().toISOString()
      }, { onConflict: 'member_id,routine_slot' })

    if (error) throw new Error(error.message)
    return { success: true, message: routine_slot === 'alternativa' ? 'Rutina alternativa asignada correctamente' : 'Rutina asignada correctamente' }
  },

  async list_workouts(params) {
    const client = getSupabaseClient(params)
    const { data, error } = await client
      .from('workout_templates')
      .select('id, name, description, goal_tag')
      .order('name')

    if (error) throw new Error(error.message)
    return { success: true, workouts: data || [] }
  },

  async unhide_post(params) {
    const { post_id } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client
      .from('feed_posts')
      .update({ is_hidden: false })
      .eq('id', post_id)
    
    if (error) throw new Error(error.message)
    return { success: true, message: 'Post restaurado y visible' }
  },

  async get_member_activity(params) {
    const { member_id, days = 7 } = params
    const client = getSupabaseClient(params)
    const startDate = new Date()
    startDate.setDate(startDate.getDate() - days)

    const { data, error } = await client
      .from('daily_activity')
      .select('activity_date, steps, distance_km, calories_kcal')
      .eq('member_id', member_id)
      .gte('activity_date', startDate.toISOString().split('T')[0])
      .order('activity_date', { ascending: false })
    
    if (error) throw new Error(error.message)
    
    const totalSteps = data?.reduce((sum, d) => sum + (d.steps || 0), 0) || 0
    const totalDistance = data?.reduce((sum, d) => sum + (d.distance_km || 0), 0) || 0
    const totalCalories = data?.reduce((sum, d) => sum + (d.calories_kcal || 0), 0) || 0
    const avgSteps = data?.length ? Math.round(totalSteps / data.length) : 0
    
    return { 
      success: true, 
      activity: data || [],
      summary: {
        total_steps: totalSteps,
        total_distance_km: Math.round(totalDistance * 100) / 100,
        total_calories: Math.round(totalCalories),
        avg_steps_per_day: avgSteps,
        days_tracked: data?.length || 0
      }
    }
  },

  async update_member_macros(params) {
    const { member_id, calories, protein_g, carbs_g, fat_g } = params
    const client = getSupabaseClient(params)
    if (!params._callerId) throw new Error('No se pudo identificar al admin que hace el cambio (assigned_by requerido)')
    // Upsert into macro_goals (one row per member)
    const { error } = await client
      .from('macro_goals')
      .upsert(
        { member_id, assigned_by: params._callerId, calories, protein_g, carbs_g, fat_g, updated_at: new Date().toISOString() },
        { onConflict: 'member_id' }
      )

    if (error) throw new Error(error.message)
    return {
      success: true,
      message: 'Macros actualizados correctamente',
      macros: { calories, protein_g, carbs_g, fat_g }
    }
  },

  async list_members(params) {
    const { limit = 20 } = params
    const client = getSupabaseClient(params)
    // Usar el RPC que ya existe para buscar socios
    const { data, error } = await client.rpc('rpc_find_member', { p_search: '' })

    if (error) {
      // Fallback: buscar en profiles directamente
      const { data: profiles, error: err2 } = await client
        .from('profiles')
        .select('id, name, email, role, has_premium, created_at')
        .order('name')
        .limit(limit)
      
      if (err2) throw new Error(err2.message)
      return { success: true, members: profiles || [], count: profiles?.length || 0 }
    }
    
    return { success: true, members: data || [], count: data?.length || 0 }
  },

  async search_recipe_ideas(params) {
    const { query = '', max_calories, min_protein, max_carbs, diet, limit = 5 } = params
    try {
      let url = `https://api.spoonacular.com/recipes/complexSearch?apiKey=${process.env.SPOONACULAR_API_KEY}&addRecipeInformation=true&addRecipeNutrition=true&fillIngredients=true&language=es&instructionsRequired=true&number=${limit}`;
      if (query) url += `&query=${encodeURIComponent(query)}`;
      if (max_calories) url += `&maxCalories=${max_calories}`;
      if (min_protein) url += `&minProtein=${min_protein}`;
      if (max_carbs) url += `&maxCarbs=${max_carbs}`;
      if (diet) url += `&diet=${encodeURIComponent(diet)}`;

      const res = await fetch(url);
      if (!res.ok) throw new Error(`Spoonacular error: ${res.status}`);
      const data = await res.json();
      console.log(`Spoonacular result for '${query}': ${data.totalResults} found. Body: ${JSON.stringify(data).substring(0, 100)}...`);
      
      const recipes = (data.results || []).map(r => {
        const nut = r.nutrition?.nutrients || [];
        const cal = nut.find(n => n.name === 'Calories')?.amount || 0;
        const prot = nut.find(n => n.name === 'Protein')?.amount || 0;
        const carbs = nut.find(n => n.name === 'Carbohydrates')?.amount || 0;
        const fat = nut.find(n => n.name === 'Fat')?.amount || 0;
        
        let instructions = r.instructions || "";
        if (!instructions && r.analyzedInstructions?.length > 0) {
          instructions = r.analyzedInstructions[0].steps.map(s => `${s.number}. ${s.step}`).join('\n');
        }

        const ingredients = (r.extendedIngredients || []).map(i => i.original).join('\n');

        return {
          id: r.id,
          title: r.title,
          image: r.image,
          readyInMinutes: r.readyInMinutes,
          servings: r.servings,
          sourceUrl: r.sourceUrl,
          macros: { calories: cal, protein: prot, carbs, fat },
          ingredients,
          instructions
        };
      });

      return { success: true, count: recipes.length, recipes };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  async save_custom_recipe(params) {
    const { title, description, ingredients, steps, category, prep_time_min, calories, protein_g, carbs_g, fats_g, image_path } = params;
    
    // Obtener el admin real (excluye cuentas de prueba @nlvipnutrition.internal;
    // ver checkin/submit/route.js para el bug real que motivó este filtro)
    const { data: admin } = await supabase.from('profiles').select('id').eq('role', 'admin').not('email', 'like', '%@nlvipnutrition.internal').limit(1).single();
    
    const { data, error } = await supabase
      .from('recipes')
      .insert({
        title,
        description,
        steps,
        ingredients,
        category,
        prep_time_min,
        calories,
        protein_g,
        carbs_g,
        fats_g,
        image_path,
        created_by: admin?.id || null
      })
      .select('id')
      .single()
    
    if (error) throw new Error(error.message)
    return { success: true, message: `Receta '${title}' guardada correctamente en el catálogo.`, id: data.id }
  },

  async link_recipe_to_diet(params) {
    const { diet_template_id, recipe_id, meal_slot } = params
    const client = getSupabaseClient(params)
    const { error } = await client
      .from('diet_recipes')
      .upsert({
        diet_template_id,
        recipe_id,
        meal_slot
      }, { onConflict: 'diet_template_id, recipe_id' })
    
    if (error) throw new Error(error.message)
    return { success: true, message: 'Receta vinculada al plan de dieta correctamente.' }
  },

  async list_catalog_recipes(params) {
    const { category, limit = 20 } = params
    const client = getSupabaseClient(params)
    let query = client.from('recipes').select('*').order('created_at', { ascending: false }).limit(limit)
    if (category) query = query.eq('category', category)

    const { data, error } = await query
    if (error) throw new Error(error.message)
    return { success: true, recipes: data || [], count: data?.length || 0 }
  },

  async bulk_import_recipes(params) {
    const { queries, limit_per_query = 5 } = params
    let totalImported = 0;
    const errors = [];
    const openaiKey = process.env.OPENAI_API_KEY;

    for (const q of queries) {
      try {
        console.log(`Searching Spoonacular for: ${q}`);
        const result = await toolExecutors.search_recipe_ideas({ query: q, limit: limit_per_query });
        console.log(`Result from search_recipe_ideas for '${q}': success=${result.success}, count=${result.count}`);
        
        if (result.success && result.recipes?.length > 0) {
          console.log(`Processing ${result.recipes.length} recipes for '${q}'`);
          for (const r of result.recipes) {
            console.log(`Attempting to save recipe: ${r.title}`);
            let translated = r;
            
            // Traducir con OpenAI si hay API Key
            if (openaiKey) {
              try {
                console.log(`Translating recipe: ${r.title}`);
                const prompt = `Translate the following recipe to SPANISH. Keep it professional and appetizing. Return ONLY valid JSON.
                Recipe to translate:
                {
                  "title": "${r.title}",
                  "ingredients": "${r.ingredients.replace(/\n/g, '\\n')}",
                  "instructions": "${r.instructions.replace(/\n/g, '\\n')}"
                }`;

                const response = await fetch('https://api.openai.com/v1/chat/completions', {
                  method: 'POST',
                  headers: { 'Authorization': `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    model: "gpt-4o",
                    messages: [{ role: "user", content: prompt }],
                    response_format: { type: "json_object" }
                  })
                });
                const responseData = await response.json();

                console.log(`Translation received for: ${r.title}`);
                const resJson = typeof responseData.choices[0].message.content === 'string'
                  ? JSON.parse(responseData.choices[0].message.content)
                  : responseData.choices[0].message.content;
                translated.title = resJson.title;
                translated.ingredients = resJson.ingredients;
                translated.instructions = resJson.instructions;
              } catch (errTranslate) {
                console.warn(`Translation failed for ${r.title}, using English: ${errTranslate.message}`);
              }
            }

            // Mapear categoría
            let category = 'snack';
            const qLower = q.toLowerCase();
            if (qLower.includes('desayuno') || qLower.includes('breakfast')) category = 'breakfast';
            else if (qLower.includes('almuerzo') || qLower.includes('lunch') || qLower.includes('comida')) category = 'lunch';
            else if (qLower.includes('cena') || qLower.includes('dinner')) category = 'dinner';

            console.log(`Saving to database: ${translated.title}`);
            const saveResult = await toolExecutors.save_custom_recipe({
              title: translated.title,
              description: `Receta saludable de ${category}: ${translated.title}`,
              ingredients: translated.ingredients,
              steps: translated.instructions,
              category,
              prep_time_min: r.readyInMinutes || 30,
              calories: Math.round(r.macros.calories),
              protein_g: Math.round(r.macros.protein),
              carbs_g: Math.round(r.macros.carbs),
              fats_g: Math.round(r.macros.fat),
              image_path: r.image
            });
            console.log(`Saved successfully: ${translated.title} -> ID: ${saveResult.id}`);
            totalImported++;
          }
        }
      } catch (e) {
        console.error(`Unhandled error in query '${q}':`, e);
        errors.push(`Error en query '${q}': ${e.message}`);
      }
    }
    return { success: true, count: totalImported, errors };
  },

  // 🍽️ NUEVA: Generar dieta completa con SISTEMA NL ELITE (mismo método que el onboarding)
  async generate_ai_diet_from_recipes(params) {
    const { member_id, prompt: extraNotes = '', goal = 'maintain', exclude_ingredients = '', preferences = '', target_calories = null } = params
    const client = getSupabaseClient(params)

    const { createClient } = await import('@supabase/supabase-js')
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const { generateNLEliteDiet } = await import('./dietGeneration')
    const result = await generateNLEliteDiet({
      supabase: adminClient,
      memberId: member_id,
      goal,
      restrictions: exclude_ingredients,
      preferences,
      extraNotes,
      calorieOverride: target_calories,
    })

    const { macros } = result
    return {
      success: true,
      diet_generated: true,
      diet_data: result,
      member_id,
      message: `✅ Dieta NL Elite generada para ${result.member_name}: ${result.tipo_dieta}. Macros: ${macros.calories} kcal, ${macros.protein_g}g proteína, ${macros.carbs_g}g carbos, ${macros.fat_g}g grasa.`,
    }
  },

  // 🩹 Ajuste puntual sobre una dieta ya generada (swap/quitar/subir·bajar
  // calorías...) usando refineDietDraft — edita el contenido real en vez de
  // regenerar una dieta nueva de cero como hacía antes generate_ai_diet_from_recipes
  // para cualquier corrección (eso cambiaba TODAS las comidas aunque solo se
  // pidiera tocar una).
  async refine_ai_diet(params) {
    const { member_id, current_diet_content, current_calories, current_protein_g, current_carbs_g, current_fat_g, correction } = params
    if (!current_diet_content || typeof current_diet_content !== 'string' || !current_diet_content.trim()) {
      throw new Error('No tengo el contenido exacto de la dieta actual para ajustarla y no debo inventarlo de memoria. Llama primero a get_member_diet con el member_id del socio para cargar su dieta real, y repite el ajuste pasando el fullDietContent y los macros que devuelva.')
    }

    const { createClient } = await import('@supabase/supabase-js')
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const { data: profile } = await adminClient
      .from('profiles')
      .select('name')
      .eq('id', member_id)
      .maybeSingle()

    const { refineDietDraft } = await import('./dietGeneration')
    const result = await refineDietDraft({
      currentContent: current_diet_content,
      currentMacros: {
        calories: current_calories,
        protein_g: current_protein_g,
        carbs_g: current_carbs_g,
        fat_g: current_fat_g,
      },
      correction,
      supabase: adminClient,
      memberId: member_id,
    })

    const dietData = {
      fullDietContent: result.content,
      macros: result.macros,
      member_name: profile?.name || null,
      physique_analysis: result.physique_analysis || null,
    }

    return {
      success: true,
      diet_generated: true,
      diet_data: dietData,
      member_id,
      message: `✅ Dieta ajustada para ${dietData.member_name || 'el socio'}.${result.changeSummary ? '\n' + result.changeSummary : ''}`,
    }
  },

    async save_ai_diet(params) {
      const { member_id } = params
      // El modelo no siempre manda diet_data con las mismas claves (ver
      // lib/dietSaveData.js): se acepta cualquiera de sus formas.
      const diet = normalizeDietData(params.diet_data)
      if (!diet) throw new Error('No tengo el contenido de la dieta que hay que guardar. Pídeme otra vez la dieta (o el ajuste) y, cuando la veas en pantalla, dime que la asigne.')
      if (!member_id) throw new Error('No sé a qué socio hay que asignarle la dieta. Dime su nombre y la asigno.')
      // diet_templates.trainer_id es obligatorio: sin él la plantilla no se puede crear.
      if (!params._callerId) throw new Error('No se pudo identificar al admin que guarda la dieta. Cierra sesión, vuelve a entrar e inténtalo de nuevo.')

      const { createClient } = await import('@supabase/supabase-js')
      const adminClient = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        { auth: { autoRefreshToken: false, persistSession: false } }
      )

      const { data: memberProfile } = await adminClient
        .from('profiles').select('name').eq('id', member_id).maybeSingle()
      if (!memberProfile) throw new Error('No encuentro al socio al que hay que asignarle la dieta. Dime su nombre otra vez y la asigno.')

      const { macros, tipo_dieta } = diet
      const member_name = (memberProfile.name && memberProfile.name.trim()) || diet.member_name || null
      // Nunca guardar en la dieta de un socio el nombre de otro (ver memberNameGuard).
      const { getOtherPeopleNames, scrubNames } = await import('./memberNameGuard')
      const fullDietContent = scrubNames(diet.fullDietContent, await getOtherPeopleNames(adminClient, member_id))

      // 1. Crear el template de dieta con el contenido completo del texto de la dieta
      const { data: template, error: tError } = await adminClient
        .from('diet_templates')
        .insert({
          trainer_id: params._callerId,
          name: `Dieta NL Elite: ${tipo_dieta || 'Personalizada'} — ${member_name || 'Socio'}`,
          calories: macros?.calories || 2000,
          protein_g: macros?.protein_g || 150,
          carbs_g: macros?.carbs_g || 200,
          fat_g: macros?.fat_g || 60,
          content: fullDietContent,
        })
        .select()
        .single()

      if (tError) throw new Error(`Error creando plantilla: ${tError.message}`)

      // 2. Asignar al socio (upsert: un socio → una dieta activa)
      const { error: aError } = await adminClient
        .from('member_diets')
        .upsert({
          member_id,
          diet_template_id: template.id,
          assigned_by: params._callerId,
          assigned_at: new Date().toISOString(),
        }, { onConflict: 'member_id' })

      if (aError) throw new Error(`Error asignando dieta: ${aError.message}`)

      // 3. Actualizar macros diarios del socio
      const { error: mError } = await adminClient.from('macro_goals').upsert({
        member_id,
        assigned_by: params._callerId,
        calories: template.calories,
        protein_g: template.protein_g,
        carbs_g: template.carbs_g,
        fat_g: template.fat_g,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'member_id' })
      if (mError) console.warn('save_ai_diet: no se pudieron actualizar macro_goals:', mError.message)

      // 4. Generar el plan de recetas acorde a las macros, en el mismo momento
      // de asignar la dieta (igual que en MemberDetailPanel).
      triggerRecipePlanGeneration(member_id, template.id, params._adminToken)

      return {
        success: true,
        message: `✅ Dieta NL Elite guardada y asignada correctamente a ${member_name || 'el socio'}.`,
        template_id: template.id,
      }
    },

  // 📖 Cargar la dieta asignada actualmente al socio, en el mismo formato
  // diet_data que devuelven generate_ai_diet_from_recipes / refine_ai_diet,
  // para poder ajustarla con refine_ai_diet sin regenerarla de cero.
  async get_member_diet(params) {
    const { member_id } = params
    const { createClient } = await import('@supabase/supabase-js')
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const { data: profile } = await adminClient
      .from('profiles').select('name').eq('id', member_id).maybeSingle()
    const memberName = profile?.name || null

    const { data: assignment } = await adminClient
      .from('member_diets')
      .select('diet_template_id, assigned_at')
      .eq('member_id', member_id)
      .order('assigned_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!assignment) {
      throw new Error(`${memberName || 'El socio'} no tiene ninguna dieta asignada. Genera una nueva con generate_ai_diet_from_recipes.`)
    }

    const { data: template, error } = await adminClient
      .from('diet_templates')
      .select('id, name, content, calories, protein_g, carbs_g, fat_g')
      .eq('id', assignment.diet_template_id)
      .maybeSingle()
    if (error || !template?.content) throw new Error(`No se pudo cargar la dieta asignada: ${error?.message || 'plantilla no encontrada'}`)

    const dietData = {
      fullDietContent: template.content,
      macros: {
        calories: template.calories,
        protein_g: template.protein_g,
        carbs_g: template.carbs_g,
        fat_g: template.fat_g,
      },
      member_name: memberName,
    }

    return {
      success: true,
      diet_generated: true,
      diet_data: dietData,
      member_id,
      message: `📖 Dieta actual de ${memberName || 'el socio'} cargada: "${template.name}" (${template.calories} kcal | P:${template.protein_g}g | HC:${template.carbs_g}g | G:${template.fat_g}g). Ya se puede ajustar.`
    }
  },

  // 🏋️ Generar una rutina personalizada para un socio (preview, no guarda)
  async generate_member_routine(params) {
    const { member_id, goal, days_per_week = 4, level = 'intermedio', session_duration_min = 60, notes = '', allow_supersets = true, equipment = [] } = params
    const { createClient } = await import('@supabase/supabase-js')
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    const { generateRoutineForMember } = await import('./routineGeneration')

    const result = await generateRoutineForMember({
      supabase: adminClient,
      member_id,
      criteria: {
        days_per_week,
        goal,
        level,
        session_duration_min,
        notes,
        allow_supersets,
        equipment
      }
    })

    const memberName = result.member_meta?.name || null
    const goalLabel = (goal || '').trim()
    const personalizedName = memberName
      ? `Rutina ${goalLabel ? goalLabel.charAt(0).toUpperCase() + goalLabel.slice(1) : 'personalizada'} – ${memberName}`
      : (result.routine.routine_name || `Rutina ${goalLabel}`)

    result.routine.routine_name = personalizedName

    return {
      success: true,
      routine_generated: true,
      routine_data: result.routine,
      replaced: result.replaced,
      injuries: result.injuries,
      physique_analysis: result.physique_analysis,
      member_name: memberName,
      member_id,
      message: memberName
        ? `✅ Rutina generada para ${memberName}: "${personalizedName}". Revisa el plan y confírmalo para asignárselo.`
        : `✅ Rutina generada: "${personalizedName}". Revísala y confirma para asignarla.`
    }
  },

  // 💾 Guardar la plantilla y asignarla al socio (acción de escritura, requiere confirmación)
  async save_member_routine(params) {
    const { member_id, trainer_id = null, routine_data: rawRoutineData, routine_slot = 'principal' } = params
    // El modelo a veces pasa el resultado completo de generate_member_routine
    // en lugar de solo el campo routine_data. Manejamos ambos casos.
    const routine_data = rawRoutineData?.routine_data || rawRoutineData
    if (!routine_data || !Array.isArray(routine_data.days) || routine_data.days.length === 0) {
      throw new Error('No hay datos de rutina para guardar. Asegúrate de pasar routine_data correcto.')
    }

    const { createClient } = await import('@supabase/supabase-js')
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    const { persistRoutine } = await import('./routinePersistence')

    let ownerTrainerId = trainer_id
    if (!ownerTrainerId) {
      // Excluye cuentas de prueba (@nlvipnutrition.internal); ver
      // checkin/submit/route.js para el bug real que motivó este filtro.
      const { data: admin } = await adminClient
        .from('profiles')
        .select('id')
        .eq('role', 'admin')
        .not('email', 'like', '%@nlvipnutrition.internal')
        .limit(1)
        .maybeSingle()
      ownerTrainerId = admin?.id || null
    }
    if (!ownerTrainerId) {
      throw new Error('No se pudo determinar el entrenador propietario de la plantilla')
    }

    const template = await persistRoutine(adminClient, {
      trainerId: ownerTrainerId,
      routine: routine_data,
      memberId: member_id
    })

    const { error: assignError } = await adminClient
      .from('member_workouts')
      .upsert({
        member_id,
        workout_template_id: template.id,
        routine_slot,
        assigned_at: new Date().toISOString()
      }, { onConflict: 'member_id,routine_slot' })

    if (assignError) throw new Error(`Error asignando la rutina: ${assignError.message}`)

    return {
      success: true,
      message: `✅ Rutina "${template.name}" guardada y asignada al socio${routine_slot === 'alternativa' ? ' como rutina alternativa' : ''}.`,
      workout_template_id: template.id
    }
  },

  // 📋 Rutina pegada a mano por el entrenador → preview en formato routine_data
  async import_routine_from_text(params) {
    const { member_id, text, routine_name } = params
    if (!text || text.trim().length < 20) throw new Error('El texto de la rutina está vacío o es demasiado corto.')
    const { createClient } = await import('@supabase/supabase-js')
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    const { data: profile } = await adminClient.from('profiles').select('name').eq('id', member_id).maybeSingle()
    const memberName = profile?.name || null
    const { importRoutineFromText } = await import('./planImport')
    const routine = await importRoutineFromText({ text, memberName, routineName: routine_name })
    routine.member_name = memberName
    routine.member_id = member_id
    const totalExercises = routine.days.reduce((n, d) => n + d.exercises.length, 0)
    return {
      success: true,
      routine_generated: true,
      routine_data: routine,
      member_name: memberName,
      member_id,
      message: `📋 Rutina "${routine.routine_name}" leída del texto: ${routine.days.length} días, ${totalExercises} ejercicios, tal cual la escribió el entrenador. Revísala y confirma para asignársela a ${memberName || 'el socio'}.`
    }
  },

  // 📋 Dieta pegada a mano por el entrenador → preview en formato diet_data
  async import_diet_from_text(params) {
    const { member_id, text, calories, protein_g, carbs_g, fat_g } = params
    if (!text || text.trim().length < 20) throw new Error('El texto de la dieta está vacío o es demasiado corto.')
    const { createClient } = await import('@supabase/supabase-js')
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    const { data: profile } = await adminClient.from('profiles').select('name').eq('id', member_id).maybeSingle()
    const memberName = profile?.name || null
    const { importDietFromText } = await import('./planImport')
    const diet = await importDietFromText({ text, memberName, macros: { calories, protein_g, carbs_g, fat_g } })
    const dietData = {
      fullDietContent: diet.content,
      macros: { calories: diet.calories, protein_g: diet.protein_g, carbs_g: diet.carbs_g, fat_g: diet.fat_g },
      member_name: memberName,
      tipo_dieta: 'Manual',
    }
    return {
      success: true,
      diet_generated: true,
      diet_data: dietData,
      member_id,
      message: `📋 Dieta leída del texto (${diet.calories} kcal · P:${diet.protein_g}g · HC:${diet.carbs_g}g · G:${diet.fat_g}g), con los alimentos y gramos tal cual los escribió el entrenador. Revísala y confirma para asignársela a ${memberName || 'el socio'}.`
    }
  },

  // 📖 Cargar la rutina asignada actualmente al socio, en el mismo formato
  // routine_data que devuelve generate_member_routine, para poder editarla
  // con add/swap/remove/modify sin regenerarla de cero.
  async get_member_routine(params) {
    const { member_id, routine_slot = 'principal' } = params
    const { createClient } = await import('@supabase/supabase-js')
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const { data: profile } = await adminClient
      .from('profiles').select('name').eq('id', member_id).maybeSingle()
    const memberName = profile?.name || null

    let { data: assignment } = await adminClient
      .from('member_workouts')
      .select('workout_template_id, routine_slot, assigned_at')
      .eq('member_id', member_id)
      .eq('routine_slot', routine_slot)
      .maybeSingle()
    if (!assignment && routine_slot === 'principal') {
      const { data: anyAssignment } = await adminClient
        .from('member_workouts')
        .select('workout_template_id, routine_slot, assigned_at')
        .eq('member_id', member_id)
        .order('assigned_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      assignment = anyAssignment
    }
    if (!assignment) {
      throw new Error(`${memberName || 'El socio'} no tiene ninguna rutina ${routine_slot} asignada. Genera una nueva con generate_member_routine.`)
    }

    const { data: template, error } = await adminClient
      .from('workout_templates')
      .select('id, name, description, medical_rationale, workout_days(id, day_number, name, workout_exercises(name, description, sets, reps, rest_seconds, order_index))')
      .eq('id', assignment.workout_template_id)
      .maybeSingle()
    if (error || !template) throw new Error(`No se pudo cargar la rutina asignada: ${error?.message || 'plantilla no encontrada'}`)

    const supersetTag = /^\[(bi|tri)-serie:(\d+)\]\s*/
    const days = (template.workout_days || [])
      .sort((a, b) => a.day_number - b.day_number)
      .map(day => ({
        day_number: day.day_number,
        day_name: day.name,
        exercises: (day.workout_exercises || [])
          .sort((a, b) => a.order_index - b.order_index)
          .map(ex => {
            const desc = ex.description || ''
            const m = desc.match(supersetTag)
            return {
              exercise_name: ex.name,
              sets: ex.sets,
              reps: ex.reps,
              rest_seconds: ex.rest_seconds,
              superset_group: m ? Number(m[2]) : null,
              notes: m ? desc.slice(m[0].length) : desc
            }
          })
      }))

    const routine_data = {
      routine_name: template.name,
      routine_description: template.description || '',
      medical_rationale: template.medical_rationale || null,
      days,
      member_name: memberName,
      member_id
    }

    const totalExercises = days.reduce((n, d) => n + d.exercises.length, 0)
    return {
      success: true,
      routine_generated: true,
      routine_data,
      member_name: memberName,
      member_id,
      message: `📖 Rutina actual de ${memberName || 'el socio'} cargada: "${template.name}" (${days.length} días, ${totalExercises} ejercicios). Ya se puede editar.`
    }
  },

  // ✏️ Sustituir un ejercicio del preview por otro del catálogo
  async swap_routine_exercise(params) {
    const { routine_data, day_index, exercise_name_to_replace, new_exercise_name } = params
    if (!routine_data || !Array.isArray(routine_data.days)) {
      throw new Error('No tengo el JSON exacto de la rutina para editarla y no debo inventarlo de memoria. Llama primero a get_member_routine con el member_id del socio para cargar su rutina actual real, y repite esta edición sobre el routine_data que devuelva.')
    }
    const updated = JSON.parse(JSON.stringify(routine_data))
    const day = _getDay(updated, day_index)
    const idx = _findExerciseIdx(day, exercise_name_to_replace)
    const catalogEx = await _findCatalogExercise(new_exercise_name)
    const old = day.exercises[idx]
    day.exercises[idx] = {
      exercise_id: catalogEx.id,
      exercise_name: catalogEx.name,
      sets: old.sets ?? catalogEx.default_sets ?? 4,
      reps: old.reps ?? catalogEx.default_reps ?? '8-10',
      rest_seconds: old.rest_seconds ?? catalogEx.default_rest_seconds ?? 90,
      superset_group: old.superset_group ?? null,
      notes: old.notes ?? ''
    }
    return {
      success: true,
      routine_generated: true,
      routine_data: updated,
      member_name: routine_data.member_name || null,
      member_id: routine_data.member_id || null,
      message: `✅ Cambiado "${old.exercise_name}" por "${catalogEx.name}" en el día ${day_index}.`
    }
  },

  // 🗑️ Quitar un ejercicio del preview
  async remove_routine_exercise(params) {
    const { routine_data, day_index, exercise_name } = params
    if (!routine_data || !Array.isArray(routine_data.days)) {
      throw new Error('No tengo el JSON exacto de la rutina para editarla y no debo inventarlo de memoria. Llama primero a get_member_routine con el member_id del socio para cargar su rutina actual real, y repite esta edición sobre el routine_data que devuelva.')
    }
    const updated = JSON.parse(JSON.stringify(routine_data))
    const day = _getDay(updated, day_index)
    const idx = _findExerciseIdx(day, exercise_name)
    const removed = day.exercises.splice(idx, 1)[0]
    return {
      success: true,
      routine_generated: true,
      routine_data: updated,
      member_name: routine_data.member_name || null,
      member_id: routine_data.member_id || null,
      message: `✅ Quitado "${removed.exercise_name}" del día ${day_index}.`
    }
  },

  // ➕ Añadir un ejercicio del catálogo al preview
  async add_routine_exercise(params) {
    const { routine_data, day_index, exercise_name, sets, reps, rest_seconds, notes } = params
    if (!routine_data || !Array.isArray(routine_data.days)) {
      throw new Error('No tengo el JSON exacto de la rutina para editarla y no debo inventarlo de memoria. Llama primero a get_member_routine con el member_id del socio para cargar su rutina actual real, y repite esta edición sobre el routine_data que devuelva.')
    }
    const updated = JSON.parse(JSON.stringify(routine_data))
    const day = _getDay(updated, day_index)
    const catalogEx = await _findCatalogExercise(exercise_name)
    const newEx = {
      exercise_id: catalogEx.id,
      exercise_name: catalogEx.name,
      sets: sets ?? catalogEx.default_sets ?? 4,
      reps: reps ?? catalogEx.default_reps ?? '8-10',
      rest_seconds: rest_seconds ?? catalogEx.default_rest_seconds ?? 90,
      superset_group: null,
      notes: (notes || '').trim()
    }
    day.exercises.push(newEx)
    return {
      success: true,
      routine_generated: true,
      routine_data: updated,
      member_name: routine_data.member_name || null,
      member_id: routine_data.member_id || null,
      message: `✅ Añadido "${catalogEx.name}" al día ${day_index} (${newEx.sets}x${newEx.reps}, descanso ${newEx.rest_seconds}s).`
    }
  },

  // 🛠️ Modificar series/reps/descanso de TODOS los ejercicios de un día
  async modify_routine_day(params) {
    const { routine_data, day_index, sets, reps, rest_seconds } = params
    if (!routine_data || !Array.isArray(routine_data.days)) {
      throw new Error('No tengo el JSON exacto de la rutina para editarla y no debo inventarlo de memoria. Llama primero a get_member_routine con el member_id del socio para cargar su rutina actual real, y repite esta edición sobre el routine_data que devuelva.')
    }
    const updated = JSON.parse(JSON.stringify(routine_data))
    const day = _getDay(updated, day_index)
    const changes = []
    if (sets !== undefined && sets !== null) changes.push(`series=${sets}`)
    if (reps !== undefined && reps !== null && reps !== '') changes.push(`reps=${reps}`)
    if (rest_seconds !== undefined && rest_seconds !== null) changes.push(`descanso=${rest_seconds}s`)
    if (changes.length === 0) {
      throw new Error('No has indicado ningún cambio (sets, reps o rest_seconds).')
    }
    if (!Array.isArray(day.exercises) || day.exercises.length === 0) {
      throw new Error(`El día ${day_index} no tiene ejercicios.`)
    }
    for (const ex of day.exercises) {
      if (sets !== undefined && sets !== null) ex.sets = sets
      if (reps !== undefined && reps !== null && reps !== '') ex.reps = reps
      if (rest_seconds !== undefined && rest_seconds !== null) ex.rest_seconds = rest_seconds
    }
    return {
      success: true,
      routine_generated: true,
      routine_data: updated,
      member_name: routine_data.member_name || null,
      member_id: routine_data.member_id || null,
      message: `✅ Día ${day_index} actualizado en ${day.exercises.length} ejercicio(s): ${changes.join(', ')}.`
    }
  },

  // 🔧 Modificar series/reps/descanso de un ejercicio existente
  async modify_routine_exercise(params) {
    const { routine_data, day_index, exercise_name, sets, reps, rest_seconds, notes } = params
    if (!routine_data || !Array.isArray(routine_data.days)) {
      throw new Error('No tengo el JSON exacto de la rutina para editarla y no debo inventarlo de memoria. Llama primero a get_member_routine con el member_id del socio para cargar su rutina actual real, y repite esta edición sobre el routine_data que devuelva.')
    }
    const updated = JSON.parse(JSON.stringify(routine_data))
    const day = _getDay(updated, day_index)
    const idx = _findExerciseIdx(day, exercise_name)
    const ex = day.exercises[idx]
    const changes = []
    if (sets !== undefined && sets !== null) { ex.sets = sets; changes.push(`series=${sets}`) }
    if (reps !== undefined && reps !== null && reps !== '') { ex.reps = reps; changes.push(`reps=${reps}`) }
    if (rest_seconds !== undefined && rest_seconds !== null) { ex.rest_seconds = rest_seconds; changes.push(`descanso=${rest_seconds}s`) }
    if (typeof notes === 'string' && notes.trim()) { ex.notes = notes.trim(); changes.push(`nota="${ex.notes}"`) }
    if (changes.length === 0) {
      throw new Error('No has indicado ningún cambio (sets, reps, rest_seconds o notes).')
    }
    return {
      success: true,
      routine_generated: true,
      routine_data: updated,
      member_name: routine_data.member_name || null,
      member_id: routine_data.member_id || null,
      message: `✅ Actualizado "${ex.exercise_name}" del día ${day_index}: ${changes.join(', ')}.`
    }
  },

  // 🚫 Añadir una aversión permanente de alimento a un socio
  async add_food_aversion(params) {
    const { member_id, food_name, reason = '' } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_add_food_aversion', {
      p_member_id: member_id,
      p_food_name: food_name,
      p_reason: reason
    })
    if (error) throw new Error(error.message)
    return {
      success: true,
      message: data.message,
      total_aversions: data.total_aversions
    }
  },

  // 📋 Listar todas las aversiones de un socio
  async list_food_aversions(params) {
    const { member_id } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_list_food_aversions', { p_member_id: member_id })
    if (error) throw new Error(error.message)
    if (!Array.isArray(data) || data.length === 0) {
      return {
        success: true,
        aversions: [],
        message: 'Este socio no tiene aversiones registradas.'
      }
    }
    return {
      success: true,
      aversions: data,
      count: data.length,
      message: `El socio tiene ${data.length} aversión(es) registrada(s):`,
      aversion_list: data.map(a => `• ${a.food_name}${a.reason ? ` (${a.reason})` : ''}`).join('\n')
    }
  },

  // ❌ Eliminar una aversión específica
  async remove_food_aversion(params) {
    const { member_id, food_name } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_remove_food_aversion', {
      p_member_id: member_id,
      p_food_name: food_name
    })
    if (error) throw new Error(error.message)
    return {
      success: true,
      message: data.message,
      total_aversions: data.total_aversions
    }
  },

  // 🧠 Memoria del asistente: notas duraderas por socio
  async add_member_note(params) {
    const { member_id, note } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_add_member_note', {
      p_member_id: member_id,
      p_note: note
    })
    if (error) throw new Error(error.message)
    return { success: true, message: data.message, total_notes: data.total_notes }
  },

  async list_member_notes(params) {
    const { member_id } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_list_member_notes', { p_member_id: member_id })
    if (error) throw new Error(error.message)
    if (!Array.isArray(data) || data.length === 0) {
      return { success: true, notes: [], message: 'Este socio no tiene notas guardadas.' }
    }
    return {
      success: true,
      notes: data,
      count: data.length,
      message: `El socio tiene ${data.length} nota(s) guardada(s):`,
      note_list: data.map(n => `• ${n.note}`).join('\n')
    }
  },

  async remove_member_note(params) {
    const { member_id, note_text } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_remove_member_note', {
      p_member_id: member_id,
      p_note_text: note_text
    })
    if (error) throw new Error(error.message)
    return { success: true, message: data.message, total_notes: data.total_notes }
  },

  // 🧠 Memoria del asistente: preferencias generales del admin (no ligadas a un socio)
  async remember_admin_preference(params) {
    const { note } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_add_admin_preference', { p_note: note })
    if (error) throw new Error(error.message)
    return { success: true, message: data.message, total_preferences: data.total_preferences }
  },

  async list_admin_preferences(params) {
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_list_admin_preferences')
    if (error) throw new Error(error.message)
    if (!Array.isArray(data) || data.length === 0) {
      return { success: true, preferences: [], message: 'No hay preferencias generales guardadas todavía.' }
    }
    return {
      success: true,
      preferences: data,
      count: data.length,
      message: `Hay ${data.length} preferencia(s) general(es) guardada(s):`,
      preference_list: data.map(p => `• ${p.note}`).join('\n')
    }
  },

  async remove_admin_preference(params) {
    const { note_text } = params
    const client = getSupabaseClient(params)
    const { data, error } = await client.rpc('rpc_remove_admin_preference', { p_note_text: note_text })
    if (error) throw new Error(error.message)
    return { success: true, message: data.message, total_preferences: data.total_preferences }
  }
  }

// Helpers para edición de rutinas (compartidos por swap/remove/add/modify)
function _getDay(routineData, dayIndex) {
  if (!routineData || !Array.isArray(routineData.days)) {
    throw new Error('routine_data inválido: falta el array days')
  }
  const i = Number(dayIndex) - 1
  if (i < 0 || i >= routineData.days.length) {
    throw new Error(`day_index fuera de rango (la rutina tiene ${routineData.days.length} día(s))`)
  }
  const day = routineData.days[i]
  if (!Array.isArray(day.exercises)) day.exercises = []
  return day
}

function _findExerciseIdx(day, name) {
  const target = String(name || '').trim().toLowerCase()
  if (!target) throw new Error('Falta el nombre del ejercicio')
  const idx = day.exercises.findIndex(e => String(e.exercise_name || '').toLowerCase().includes(target))
  if (idx < 0) {
    const lista = day.exercises.map(e => e.exercise_name).join(', ') || '(vacío)'
    throw new Error(`No encontré "${name}" en ese día. Ejercicios actuales: ${lista}`)
  }
  return idx
}

async function _findCatalogExercise(name) {
  const target = String(name || '').trim()
  if (!target) throw new Error('Falta el nombre del ejercicio del catálogo')
  const { createClient } = await import('@supabase/supabase-js')
  const adminClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const { data, error } = await adminClient
    .from('exercises')
    .select('id, name, name_aliases, muscle_primary, default_sets, default_reps, default_rest_seconds')
    .eq('is_global', true)
    .order('name')
  if (error) throw new Error(`Error consultando catálogo: ${error.message}`)

  // Igual que search_exercise_catalog: el admin/la IA pueden pedir un
  // ejercicio por un nombre distinto al oficial del catálogo (p.ej.
  // "sentadilla hack" en vez de "hack squat"), así que también se compara
  // contra los alias conocidos, no solo contra el nombre exacto.
  const needle = target.toLowerCase()
  const matches = (data || []).filter(e =>
    e.name.toLowerCase().includes(needle) ||
    (e.name_aliases || []).some(a => a.toLowerCase().includes(needle))
  )
  if (matches.length === 0) {
    throw new Error(`"${name}" no existe en el catálogo de ejercicios.`)
  }
  return matches[0]
}

// Ejecutar una herramienta por nombre
export async function executeTool(toolName, params, adminToken) {
  const executor = toolExecutors[toolName]
  if (!executor) {
    throw new Error(`Herramienta desconocida: ${toolName}`)
  }

  // Si hay token de admin, crear un cliente con el JWT en los headers globales.
  // Esto hace que las RPCs vean al admin via auth.uid() (necesario para is_admin()).
  let enhancedParams = params
  if (adminToken) {
    const { createClient } = await import('@supabase/supabase-js')
    const authClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      {
        global: {
          headers: { Authorization: `Bearer ${adminToken}` }
        },
        auth: {
          persistSession: false,
          autoRefreshToken: false
        }
      }
    )
    const { data: { user: caller } } = await authClient.auth.getUser()
    enhancedParams = { ...params, _supabaseClient: authClient, _callerId: caller?.id || null, _adminToken: adminToken }
  }

  return await executor(enhancedParams)
}

// Generar plan de ejecución legible para el usuario
export function generateExecutionPlan(toolCalls, toolResults = {}) {
  return toolCalls.map(call => {
    const args = JSON.parse(call.function.arguments || '{}')
    const result = toolResults[call.id]
    
    let description = ''
    let icon = '🔧'
    
    switch (call.function.name) {
      case 'find_member':
        icon = '🔍'
        description = `Buscar socio: "${args.search}"`
        break
      case 'get_member_summary':
        icon = '📋'
        description = `Ver resumen del socio`
        break
      case 'apply_full_member_plan':
        icon = '🎯'
        const goalText = { fat_loss: 'pérdida de grasa', maintain: 'mantenimiento', muscle_gain: 'ganar músculo' }
        description = `Aplicar plan de ${goalText[args.goal] || args.goal} al socio`
        break
      case 'assign_trainer_to_member':
        icon = '👥'
        description = `Asignar entrenador al socio`
        break
      case 'create_invitation_code':
        icon = '🎟️'
        description = `Crear código de invitación (${args.max_uses || 10} usos, ${args.expire_days || 30} días)`
        break
      case 'create_notice':
        icon = '📢'
        description = `Crear aviso: "${args.title}"` + (args.member_id ? ' (para un socio)' : ' (para todos)')
        break
      case 'hide_post':
        icon = '🚫'
        description = `Ocultar post del feed`
        break
      case 'get_gym_dashboard':
        icon = '📊'
        description = `Ver resumen del gimnasio`
        break
      case 'list_trainers':
        icon = '👨‍🏫'
        description = `Listar entrenadores`
        break
      case 'list_recent_posts':
        icon = '📝'
        description = `Ver posts recientes`
        break
      case 'generate_diet_plan':
        icon = '🥗'
        const dietGoalText = { fat_loss: 'pérdida de grasa', maintain: 'mantenimiento', muscle_gain: 'ganancia muscular' }
        description = `Generar plan de dieta (${dietGoalText[args.goal] || args.goal})`
        break
      case 'assign_workout_to_member':
        icon = '🏋️'
        description = `Asignar rutina al socio`
        break
      case 'list_workouts':
        icon = '📚'
        description = `Listar rutinas disponibles`
        break
      case 'unhide_post':
        icon = '👁️'
        description = `Restaurar post del feed`
        break
      case 'get_member_activity':
        icon = '👟'
        description = `Ver actividad física del socio (${args.days || 7} días)`
        break
      case 'update_member_macros':
        icon = '🎯'
        description = `Actualizar macros: ${args.calories}kcal, P:${args.protein_g}g, C:${args.carbs_g}g, G:${args.fat_g}g`
        break
      case 'list_members':
        icon = '👥'
        description = `Listar socios del gimnasio`
        break
      case 'generate_ai_diet_from_recipes':
        icon = '🍽️'
        description = `Generar dieta personalizada con IA para ${args.member_name || 'el socio'}: "${args.prompt || args.goal}"`
        break
      case 'save_ai_diet': {
        icon = '💾'
        const d = normalizeDietData(args.diet_data)
        const kcal = d?.macros?.calories ? ` de ${d.macros.calories} kcal` : ''
        description = `Guardar y asignar la dieta${kcal} a ${d?.member_name || 'el socio'}`
        break
      }
      case 'generate_member_routine':
        icon = '🏋️'
        description = `Generar rutina IA para el socio (${args.goal || 'personalizada'}, ${args.days_per_week || 4} días)`
        break
      case 'save_member_routine':
        icon = '💾'
        description = `Guardar y asignar rutina al socio`
        break
      case 'import_routine_from_text':
        icon = '📋'
        description = `Leer la rutina pegada por el entrenador (sin cambiarla)`
        break
      case 'import_diet_from_text':
        icon = '📋'
        description = `Leer la dieta pegada por el entrenador (sin cambiarla)`
        break
      case 'get_member_routine':
        icon = '📖'
        description = `Cargar la rutina ${args.routine_slot || 'principal'} actual del socio`
        break
      case 'get_member_diet':
        icon = '📖'
        description = `Cargar la dieta actual del socio`
        break
      case 'swap_routine_exercise':
        icon = '🔄'
        description = `Cambiar "${args.exercise_name_to_replace}" por "${args.new_exercise_name}" (día ${args.day_index})`
        break
      case 'remove_routine_exercise':
        icon = '🗑️'
        description = `Quitar "${args.exercise_name}" del día ${args.day_index}`
        break
      case 'add_routine_exercise':
        icon = '➕'
        description = `Añadir "${args.exercise_name}" al día ${args.day_index}`
        break
      case 'modify_routine_exercise':
        icon = '🔧'
        const mods = []
        if (args.sets) mods.push(`${args.sets} series`)
        if (args.reps) mods.push(`${args.reps} reps`)
        if (args.rest_seconds) mods.push(`descanso ${args.rest_seconds}s`)
        description = `Modificar "${args.exercise_name}" día ${args.day_index}: ${mods.join(', ') || '(sin cambios)'}`
        break
      case 'modify_routine_day':
        icon = '🛠️'
        const dayMods = []
        if (args.sets) dayMods.push(`${args.sets} series`)
        if (args.reps) dayMods.push(`${args.reps} reps`)
        if (args.rest_seconds) dayMods.push(`descanso ${args.rest_seconds}s`)
        description = `Modificar TODO el día ${args.day_index}: ${dayMods.join(', ') || '(sin cambios)'}`
        break
      case 'add_food_aversion':
        icon = '🚫'
        description = `Excluir alimento permanente: "${args.food_name}"${args.reason ? ` (${args.reason})` : ''}`
        break
      case 'list_food_aversions':
        icon = '📋'
        description = `Ver aversiones de alimentos del socio`
        break
      case 'remove_food_aversion':
        icon = '❌'
        description = `Eliminar exclusión permanente de "${args.food_name}"`
        break
      case 'add_member_note':
        icon = '🧠'
        description = `Recordar sobre el socio: "${args.note}"`
        break
      case 'list_member_notes':
        icon = '📋'
        description = `Ver notas guardadas del socio`
        break
      case 'remove_member_note':
        icon = '❌'
        description = `Eliminar nota del socio: "${args.note_text}"`
        break
      case 'remember_admin_preference':
        icon = '🧠'
        description = `Recordar preferencia general: "${args.note}"`
        break
      case 'list_admin_preferences':
        icon = '📋'
        description = `Ver preferencias generales guardadas`
        break
      case 'remove_admin_preference':
        icon = '❌'
        description = `Eliminar preferencia general: "${args.note_text}"`
        break
      default:
        description = `${call.function.name}`
    }

    return {
      id: call.id,
      name: call.function.name,
      icon,
      description,
      args,
      result,
      needsConfirmation: ['apply_full_member_plan', 'assign_trainer_to_member', 'create_invitation_code', 'create_notice', 'hide_post', 'save_ai_diet', 'save_member_routine'].includes(call.function.name)
    }
  })
}
