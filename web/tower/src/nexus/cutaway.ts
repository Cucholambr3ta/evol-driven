// Geometry of the Nexus cutaway floor (origin: nexus-g3-r1/g4 modelo.json, owner-approved G3-R3). World units, not pixels.
export const CUTAWAY = {
	"width": 1440,
	"height": 624,
	"origin": [
		522,
		124
	],
	"rooms": [
		{
			"id": "planeacion",
			"x": 8,
			"y": 0,
			"w": 240,
			"d": 84,
			"door": [
				128,
				84
			],
			"anchor": [
				128,
				70
			]
		},
		{
			"id": "taller",
			"x": 284,
			"y": 0,
			"w": 240,
			"d": 84,
			"door": [
				404,
				84
			],
			"anchor": [
				404,
				70
			]
		},
		{
			"id": "laboratorio",
			"x": 560,
			"y": 0,
			"w": 240,
			"d": 84,
			"door": [
				680,
				84
			],
			"anchor": [
				680,
				70
			]
		},
		{
			"id": "motor",
			"x": 312,
			"y": 168,
			"w": 184,
			"d": 84,
			"door": [
				404,
				252
			],
			"anchor": [
				404,
				238
			]
		},
		{
			"id": "revision",
			"x": 8,
			"y": 336,
			"w": 240,
			"d": 84,
			"door": [
				128,
				420
			],
			"anchor": [
				128,
				406
			]
		},
		{
			"id": "biblioteca",
			"x": 284,
			"y": 336,
			"w": 240,
			"d": 84,
			"door": [
				404,
				420
			],
			"anchor": [
				404,
				406
			]
		},
		{
			"id": "descanso",
			"x": 560,
			"y": 336,
			"w": 240,
			"d": 84,
			"door": [
				680,
				420
			],
			"anchor": [
				680,
				406
			]
		}
	],
	"layers": [
		{
			"name": "base",
			"depth": -1000
		},
		{
			"name": "planeacion-muros",
			"depth": 2
		},
		{
			"name": "taller-muros",
			"depth": 2
		},
		{
			"name": "laboratorio-muros",
			"depth": 2
		},
		{
			"name": "planeacion",
			"depth": 60
		},
		{
			"name": "taller",
			"depth": 60
		},
		{
			"name": "laboratorio",
			"depth": 60
		},
		{
			"name": "planeacion-frente",
			"depth": 87
		},
		{
			"name": "taller-frente",
			"depth": 87
		},
		{
			"name": "laboratorio-frente",
			"depth": 87
		},
		{
			"name": "pilar-248-136",
			"depth": 144
		},
		{
			"name": "pilar-560-136",
			"depth": 144
		},
		{
			"name": "motor-muros",
			"depth": 170
		},
		{
			"name": "motor",
			"depth": 228
		},
		{
			"name": "motor-frente",
			"depth": 255
		},
		{
			"name": "pilar-248-320",
			"depth": 328
		},
		{
			"name": "pilar-560-320",
			"depth": 328
		},
		{
			"name": "revision-muros",
			"depth": 338
		},
		{
			"name": "biblioteca-muros",
			"depth": 338
		},
		{
			"name": "descanso-muros",
			"depth": 338
		},
		{
			"name": "revision",
			"depth": 396
		},
		{
			"name": "biblioteca",
			"depth": 396
		},
		{
			"name": "descanso",
			"depth": 396
		},
		{
			"name": "revision-frente",
			"depth": 423
		},
		{
			"name": "biblioteca-frente",
			"depth": 423
		},
		{
			"name": "descanso-frente",
			"depth": 423
		}
	]
} as const;
