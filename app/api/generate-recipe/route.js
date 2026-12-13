import { NextResponse } from 'next/server'
import OpenAI from 'openai'
import { checkRateLimit, getIdentifier } from '@/lib/rateLimit'
import { readOptionalSession } from '@/lib/optionalSession'

function getOpenAIClient() {
  // Leer la API key en cada request para asegurar que esté disponible
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY no está configurada en las variables de entorno')
  }
  return new OpenAI({ apiKey })
}

// Función para buscar imagen de receta en Unsplash
async function searchRecipeImage(recipeName) {
  try {
    // Usar la API de Unsplash para buscar imágenes
    const searchQuery = encodeURIComponent(`${recipeName} food recipe dish`)
    const response = await fetch(
      `https://api.unsplash.com/search/photos?query=${searchQuery}&per_page=1&orientation=landscape`,
      {
        headers: {
          'Authorization': `Client-ID ${process.env.UNSPLASH_ACCESS_KEY || 'demo'}`
        }
      }
    )
    
    if (response.ok) {
      const data = await response.json()
      if (data.results && data.results.length > 0) {
        return data.results[0].urls.regular
      }
    }
    
    // Si no hay Unsplash, usar imagen placeholder de comida
    return `https://source.unsplash.com/800x600/?${encodeURIComponent(recipeName)},food,recipe`
  } catch (error) {
    console.error('Error searching image:', error)
    return `https://source.unsplash.com/800x600/?healthy,food,recipe`
  }
}

export async function POST(request) {
  try {
    // Receta desde una foto: es una herramienta del panel (admin y entrenadores).
    const session = await readOptionalSession(request)
    if (session.error) return NextResponse.json({ error: session.error }, { status: session.status })
    if (session.user && !['admin', 'trainer'].includes(session.role)) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 })
    }
    const limit = await checkRateLimit(getIdentifier(request), 10, 60_000)
    if (!limit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones. Espera un minuto.' }, { status: 429 })
    }

    // Obtener la API key en el momento de la request
    const apiKey = process.env.OPENAI_API_KEY
    
    // Verificar API key primero
    if (!apiKey) {
      console.error('ERROR: OPENAI_API_KEY no está configurada')
      return NextResponse.json({ 
        error: 'Error de configuración: La API key de OpenAI no está configurada en el servidor. Contacta al administrador.',
        debug: 'OPENAI_API_KEY is missing'
      }, { status: 500 })
    }

    // Verificar formato básico de la API key
    if (!apiKey.startsWith('sk-')) {
      console.error('ERROR: OPENAI_API_KEY tiene formato inválido')
      return NextResponse.json({ 
        error: 'Error de configuración: La API key de OpenAI tiene un formato inválido.',
        debug: 'Invalid API key format'
      }, { status: 500 })
    }

    const { imageBase64, imageUrl } = await request.json()

    if (!imageBase64 && !imageUrl) {
      return NextResponse.json({ error: 'Se requiere una imagen del producto' }, { status: 400 })
    }

    // Prepare the image for the API
    const imageContent = imageBase64 
      ? { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } }
      : { type: 'image_url', image_url: { url: imageUrl } }

    // Obtener cliente de OpenAI
    const openai = getOpenAIClient()

    // Paso 1: Analizar el producto con visión
    const analysisResponse = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: `Eres un chef nutricionista experto. Analiza fotos de productos alimenticios e ingredientes.

Tu tarea es:
1. Identificar el producto/ingrediente en la foto
2. Crear una receta saludable y deliciosa usando ese producto como ingrediente principal
3. Calcular los macronutrientes de la receta completa

IMPORTANTE:
- Responde SOLO con JSON válido, sin texto adicional
- La receta debe ser saludable y apta para deportistas
- Incluye instrucciones paso a paso claras
- Calcula los macros para 1 porción

Formato de respuesta (JSON):
{
  "producto_detectado": "Nombre del producto en la foto",
  "receta": {
    "nombre": "Nombre creativo de la receta",
    "descripcion": "Breve descripción apetitosa de la receta",
    "categoria": "desayuno" | "almuerzo" | "cena" | "snack" | "postre",
    "tiempo_preparacion": "15 minutos",
    "porciones": 2,
    "dificultad": "fácil" | "media" | "difícil",
    "ingredientes": [
      "200g del producto principal",
      "ingrediente 2 con cantidad",
      "ingrediente 3 con cantidad"
    ],
    "instrucciones": [
      "Paso 1: descripción del paso",
      "Paso 2: descripción del paso",
      "Paso 3: descripción del paso"
    ],
    "macros_por_porcion": {
      "calorias": número,
      "proteinas_g": número,
      "carbohidratos_g": número,
      "grasas_g": número,
      "fibra_g": número
    },
    "consejos": "Consejo opcional para mejorar la receta o variaciones"
  }
}`
        },
        {
          role: 'user',
          content: [
            { 
              type: 'text', 
              text: 'Analiza este producto alimenticio y crea una receta saludable y deliciosa usándolo como ingrediente principal. Responde solo con JSON.' 
            },
            imageContent
          ]
        }
      ],
      max_tokens: 1500,
      temperature: 0.7
    })

    const content = analysisResponse.choices[0]?.message?.content || ''
    
    // Parse the JSON response
    let recipeData
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        recipeData = JSON.parse(jsonMatch[0])
      } else {
        throw new Error('No JSON found in response')
      }
    } catch (parseError) {
      console.error('Parse error:', parseError, 'Content:', content)
      return NextResponse.json({ 
        error: 'No se pudo generar la receta. Intenta con otra imagen.' 
      }, { status: 400 })
    }

    // Paso 2: Buscar imagen de la receta
    const recipeImageUrl = await searchRecipeImage(recipeData.receta.nombre)

    // Combinar todo
    const result = {
      success: true,
      producto_detectado: recipeData.producto_detectado,
      receta: {
        ...recipeData.receta,
        imagen_url: recipeImageUrl
      }
    }

    return NextResponse.json(result)

  } catch (error) {
    console.error('Recipe generation error:', error)
    
    // Mejorar mensaje de error según el tipo
    let errorMessage = 'Error al generar la receta'
    let statusCode = 500
    
    if (error.status === 401) {
      errorMessage = 'Error de autenticación con OpenAI. La API key puede ser inválida o estar expirada. Por favor, verifica la configuración en Vercel.'
      statusCode = 401
    } else if (error.status === 429) {
      errorMessage = 'Has excedido el límite de uso de la API de OpenAI. Intenta de nuevo más tarde.'
      statusCode = 429
    } else if (error.status === 400) {
      errorMessage = 'La imagen no pudo ser procesada. Intenta con otra imagen.'
      statusCode = 400
    } else if (error.message) {
      errorMessage = error.message
    }
    
    return NextResponse.json(
      { 
        error: errorMessage,
        details: process.env.NODE_ENV === 'development' ? error.message : undefined
      },
      { status: statusCode }
    )
  }
}
