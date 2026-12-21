First scene of a chapter:
{"title": string up to 24 characters, "say": narration, "parts": [part, ...], "hidden": [target, ...], "moves": [move, ...]}
Every other scene:
{"title": string up to 24 characters, "say": narration, "wait": seconds, "moves": [move, ...]}

"parts" is the whole stage of the chapter: 1 to 3 parts, stacked top to bottom in this order, with everything this chapter will ever need. Viewers watch on a phone: keep it to about 12 rows, nodes, items and lines together, or the text gets too small. Parts of an earlier chapter are gone. "hidden" lists what isn't there yet; a later "show" brings it on. Start with little on screen and bring each thing on when the story first needs it.

"say": 15 to 55 plain spoken words. Short sentences. No sentence of one word. Put {name} directly before a word to mark it, like "each row has a {key}key". Names are lowercase letters and digits, unique in the scene. Use 1 to 5 marks. Put the mark on the word that says what changes.

"wait": only in the scene where the viewer should work something out: 3 to 6 seconds of silence after the question. Leave it out everywhere else.

Every part needs an "id" (lowercase letters and digits, unique in the stage). Keep labels to one to three words.
{"id","kind":"flow","nodes":[{"id","text","icon"}],"links":[["nodeid","nodeid"]]} boxes joined by arrows: who talks to whom. 2 to 5 nodes, text up to 14 characters. Things can travel along the arrows, both ways. Nodes that start at the same point stand side by side
{"id","kind":"table","name":string,"columns":[up to 4 strings],"widest":[numbers],"rows":[[strings]]} real data or the state of something. Up to 5 rows, each cell up to 10 characters. "widest" is the most characters each column will ever hold, also after later changes; keep the sum under 32. "" is an empty cell that can be filled later, "..." draws a grey line for text that doesn't matter
{"id","kind":"code","language":"python","lines":[strings]} set language to the actual language for syntax coloring, omit for pseudocode. Up to 8 lines, each up to 40 characters. Use for syntax. To walk through execution, use code alone with "trace":["total","n"] (0–3 variable names, up to 10 characters each). Keep all lines visible and fixed, at most 24 characters each, spaces for indentation. Supply the trace yourself. Only ["m","focus","c.l2"] to mark the executing line until the next focus, and ["m","change","c.v0","5"] or ["m","change","c.out","5"] for variable values (up to 10 characters) or latest printed output (18). Use the code id in place of c. Revisit loop lines, skip untaken branches. Show effects when spoken, prediction answers in the next scene.
{"id","kind":"tree","levels":[{"id","items":[strings],"on":number}]} a search or a hierarchy from the top down, with one way through it. 2 to 4 levels of 1 to 5 boxes; "on" is the position of the box on the way. Name the box on the way and only the others that matter, up to 8 characters; "" draws a page of grey lines
{"id","kind":"count","value":number,"label":string,"of":number,"ofLabel":string} one big number, and a grid of "of" squares drawn to scale with "value" of them lit. Any total works: give the real one, even millions. Label up to 18 characters. Leave out "of" and "ofLabel" when the number is not part of a total
{"id","kind":"bars","items":[{"label","value":number,"unit"}]} 2 to 5 items; a bar can grow or shrink
{"id":"p","kind":"plot","x":{"label":"Load","ticks":[0,10]},"y":{"label":"Delay","ticks":[0,20]},"lines":[{"id":"a","points":[[0,0],[10,20]]}],"markers":[{"id":"m","at":[5,10]}]} alone on stage. Fixed axes: labels with units (18 chars), 2–4 short well-spaced increasing ticks. 1–3 lines of 2–8 in-range points in increasing x order, optional "dashed":true. Up to 2 optional markers. Lines and markers have distinct ids and optional labels (10 chars). Only show, hide and focus: p, p.a, p.a.s0 (first segment), p.m. List later reveals in hidden. Show parents before children. Reveal prediction answers in the next scene.
{"id","kind":"steps","items":[strings]} 2 to 5 items, each up to 36 characters. An order of events the story walks through, never a summary
{"id","kind":"pair","left":{"title","icon","points":[strings]},"right":{"title","icon","points":[strings]}} 2 or 3 points a side, each up to 18 characters. Its points can't change, so it is rarely a good stage

"icon" is one of: user, users, server, database, page, folder, table, lock, key, clock, cloud, web, phone, computer, chip, memory, message, queue, box, bin, shield, code, search, money, gear, stop, ok, warning. Give every flow node and pair side one. For a technology, use its exact name as the node text or side title so its logo can replace the icon.

"moves": [mark, action, target, value]. The mark must be a mark in this scene's "say". Each mark is used at least once.
["m","send","f.client","f.server","GET /cart"] something travels along the arrow between two nodes and lights up where it arrives. The text is what travels, up to 12 characters, and may be left out. Two sends on one mark follow each other, and a change written after a send on the same mark waits until it has arrived
["m","change","t.r0c1","8"] a cell, a code line, a step, a flow node or a tree level gets new text. A count or a bar gets a new number: ["m","change","c",4], ["m","change","b.i1",900]
["m","show","t"], ["m","hide","t.r2"] brings on or takes away. To build a table, list or code line by line, hide the whole part and show its rows, items or lines one at a time: each comes alone
["m","focus","t.r1"] accent colour; everything else goes grey until the next mark
["m","fail","f.server"] error colour, only for what goes wrong
Targets: "id" for a whole part, or one piece: "id.r0" a table row, "id.r0c1" a table cell, "id.l3" a code line, "id.nodeid" a flow node, "id.levelid" the box on the way in that tree level, "id.i2" a steps or bars item, "id.left" or "id.right" a pair side. Counting starts at 0.
