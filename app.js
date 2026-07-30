/* =============================================================
   CFG Visualizer — App Logic
   Parser · CFG Builder · Cytoscape Renderer · UI Controller
   ============================================================= */

// =============================================================
// PARSER — Recursive-descent parser for English pseudo-code
// =============================================================
class Parser {
    constructor(code) {
        // Auto-detect and convert Python/colon-style syntax to keyword-style
        if (this._needsColonConversion(code)) {
            code = this._convertColonStyle(code);
        }
        this.raw = code;
        this.lines = this._preprocess(code);
        this.pos = 0;
    }

    // Detect if code uses Python/colon-style syntax (if x>5:, else:, while:, for:)
    _needsColonConversion(code) {
        const lines = code.split('\n');
        for (const line of lines) {
            const t = line.trim().toLowerCase();
            if ((t.startsWith('if ') && t.endsWith(':') && !t.endsWith(' then')) ||
                (t.startsWith('elif ') && t.endsWith(':')) ||
                t === 'else:' ||
                (t.startsWith('while ') && t.endsWith(':') && !t.endsWith(' do')) ||
                (t.startsWith('for ') && t.endsWith(':') && !t.endsWith(' do'))) {
                return true;
            }
        }
        return false;
    }

    // Convert Python/colon-style indentation-based blocks to keyword-style
    _convertColonStyle(code) {
        const rawLines = code.split('\n');
        const result = [];
        const stack = []; // { indent, type }

        for (let i = 0; i < rawLines.length; i++) {
            let line = rawLines[i];

            // Strip inline comments
            const hashIdx = line.indexOf('#');
            if (hashIdx !== -1) line = line.substring(0, hashIdx);
            const slashIdx = line.indexOf('//');
            if (slashIdx !== -1) line = line.substring(0, slashIdx);

            const rtrimmed = line.replace(/\s+$/, '');
            const indentMatch = rtrimmed.match(/^(\s*)/);
            const indent = indentMatch ? indentMatch[1].length : 0;
            const trimmed = rtrimmed.trim();

            if (trimmed.length === 0) continue;

            const lower = trimmed.toLowerCase();
            const spaces = ' '.repeat(indent);

            // Close blocks whose body ended (current indent ≤ block indent)
            while (stack.length > 0) {
                const top = stack[stack.length - 1];
                if (indent <= top.indent) {
                    // Don't close if this is else/elif at the same level as an if
                    if (top.type === 'if' && indent === top.indent &&
                        (lower === 'else:' || lower === 'else' ||
                         lower.startsWith('elif ') || lower.startsWith('else if '))) {
                        break;
                    }
                    stack.pop();
                    result.push(' '.repeat(top.indent) + 'end' + top.type);
                } else {
                    break;
                }
            }

            // Process the line
            if (lower.startsWith('if ') && lower.endsWith(':')) {
                const cond = trimmed.substring(3, trimmed.length - 1).trim();
                result.push(`${spaces}if ${cond} then`);
                stack.push({ indent, type: 'if' });
            } else if (lower.startsWith('elif ') && lower.endsWith(':')) {
                const cond = trimmed.substring(5, trimmed.length - 1).trim();
                result.push(`${spaces}else`);
                result.push(`${spaces}if ${cond} then`);
                stack.push({ indent, type: 'if' });
            } else if (lower === 'else:') {
                result.push(`${spaces}else`);
            } else if (lower.startsWith('while ') && lower.endsWith(':')) {
                const cond = trimmed.substring(6, trimmed.length - 1).trim();
                result.push(`${spaces}while ${cond} do`);
                stack.push({ indent, type: 'while' });
            } else if (lower.startsWith('for ') && lower.endsWith(':')) {
                let inner = trimmed.substring(4, trimmed.length - 1).trim();
                // Convert Python range() syntax
                const rangeMatch = inner.match(/^(\w+)\s+in\s+range\s*\((.+)\)$/i);
                if (rangeMatch) {
                    const v = rangeMatch[1];
                    const args = rangeMatch[2].split(',').map(s => s.trim());
                    let start = '0', end, step;
                    if (args.length === 1) {
                        const n = parseInt(args[0]);
                        end = isNaN(n) ? `${args[0]} - 1` : String(n - 1);
                    } else if (args.length >= 2) {
                        start = args[0];
                        const n = parseInt(args[1]);
                        end = isNaN(n) ? `${args[1]} - 1` : String(n - 1);
                        if (args.length >= 3) step = args[2];
                    }
                    let forLine = `for ${v} from ${start} to ${end}`;
                    if (step) forLine += ` step ${step}`;
                    result.push(`${spaces}${forLine} do`);
                } else {
                    // Try "i = 1 to 10" or "i from 1 to 10" already in the text
                    result.push(`${spaces}for ${inner} do`);
                }
                stack.push({ indent, type: 'for' });
            } else {
                result.push(`${spaces}${trimmed}`);
            }
        }

        // Close remaining open blocks
        while (stack.length > 0) {
            const top = stack.pop();
            result.push('end' + top.type);
        }

        return result.join('\n');
    }

    _preprocess(code) {
        const result = [];
        const rawLines = code.split('\n');
        for (let i = 0; i < rawLines.length; i++) {
            let text = rawLines[i];
            // Strip comments (# or //)
            const hashIdx = text.indexOf('#');
            if (hashIdx !== -1) text = text.substring(0, hashIdx);
            const slashIdx = text.indexOf('//');
            if (slashIdx !== -1) text = text.substring(0, slashIdx);
            text = text.trim();
            if (text.length > 0) {
                result.push({ text, lower: text.toLowerCase(), lineNum: i + 1 });
            }
        }
        return result;
    }

    current() { return this.pos < this.lines.length ? this.lines[this.pos] : null; }
    peek() { return this.current()?.lower || ''; }
    advance() { this.pos++; }

    error(msg, lineNum) {
        const ln = lineNum || (this.current()?.lineNum) || '?';
        throw new ParseError(msg, ln);
    }

    expect(keywords) {
        const line = this.peek();
        const arr = Array.isArray(keywords) ? keywords : [keywords];
        if (!arr.some(kw => line === kw)) {
            this.error(`Expected "${arr.join('" or "')}" but got "${this.current()?.text || 'end of input'}"`,
                this.current()?.lineNum);
        }
        this.advance();
    }

    // ---- Main entry ----
    parse() {
        if (this.lines.length === 0) this.error('Empty program — enter some code', 0);
        const body = this.parseStatementList(() => false);
        if (this.pos < this.lines.length) {
            this.error(`Unexpected keyword: "${this.current().text}"`, this.current().lineNum);
        }
        return { type: 'program', body };
    }

    parseStatementList(isTerminator) {
        const stmts = [];
        while (this.pos < this.lines.length) {
            if (isTerminator(this.peek())) break;
            stmts.push(this.parseStatement());
        }
        return stmts;
    }

    parseStatement() {
        const line = this.peek();
        if (this._isIf(line))     return this.parseIf();
        if (this._isWhile(line))  return this.parseWhile();
        if (this._isFor(line))    return this.parseFor();
        if (this._isRepeat(line)) return this.parseRepeat();
        if (this._isSwitch(line)) return this.parseSwitch();
        // Check for stray closing keywords
        if (['endif', 'endwhile', 'endfor', 'endswitch', 'else', 'until', 'case', 'default', 'default:'].includes(line) ||
            line.startsWith('case ') || line.startsWith('until ')) {
            this.error(`Unexpected keyword: "${this.current().text}"`, this.current().lineNum);
        }
        // Sequential statement
        const cur = this.current();
        this.advance();
        return { type: 'statement', text: cur.text, lineNum: cur.lineNum };
    }

    // ---- Keyword detection ----
    _isIf(l)     { return l.startsWith('if ') && (l.endsWith(' then') || l.includes(' then ')); }
    _isWhile(l)  { return l.startsWith('while ') && (l.endsWith(' do') || l.includes(' do ')); }
    _isFor(l)    { return l.startsWith('for ') && (l.endsWith(' do') || l.includes(' do ')); }
    _isRepeat(l) { return l === 'repeat'; }
    _isSwitch(l) { return l.startsWith('switch ') || l === 'switch'; }

    // ---- If / Else / Endif ----
    parseIf() {
        const cur = this.current();
        let cond = cur.text;
        // Extract condition from "if <cond> then"
        cond = cond.substring(cond.toLowerCase().indexOf('if') + 2);
        const thenIdx = cond.toLowerCase().lastIndexOf(' then');
        if (thenIdx !== -1) cond = cond.substring(0, thenIdx);
        cond = cond.trim();
        const condLine = cur.lineNum;
        this.advance();

        const isTermThen = (l) => l === 'else' || l.startsWith('else if ') || l === 'endif';
        const thenBody = this.parseStatementList(isTermThen);

        let elseBody = [];
        if (this.current()) {
            const l = this.peek();
            if (l === 'else') {
                this.advance();
                elseBody = this.parseStatementList((l) => l === 'endif');
            } else if (l.startsWith('else if ')) {
                // Treat "else if" as else { if ... }
                // Rewrite current line from "else if X then" to "if X then"
                this.lines[this.pos] = {
                    text: this.current().text.substring(5), // remove "else "
                    lower: this.current().lower.substring(5),
                    lineNum: this.current().lineNum
                };
                elseBody = [this.parseIf()];
                // After the inner if parses, it consumed its own endif.
                // The outer if also needs an endif, but they share one.
                // So we return directly without consuming another endif.
                return { type: 'if', condition: cond, condLineNum: condLine, thenBody, elseBody };
            }
        }

        if (!this.current() || this.peek() !== 'endif') {
            this.error(`Missing "endif" for "if" at line ${condLine}`);
        }
        this.advance(); // consume endif
        return { type: 'if', condition: cond, condLineNum: condLine, thenBody, elseBody };
    }

    // ---- While / Endwhile ----
    parseWhile() {
        const cur = this.current();
        let cond = cur.text;
        cond = cond.substring(cond.toLowerCase().indexOf('while') + 5);
        const doIdx = cond.toLowerCase().lastIndexOf(' do');
        if (doIdx !== -1) cond = cond.substring(0, doIdx);
        cond = cond.trim();
        const condLine = cur.lineNum;
        this.advance();

        const body = this.parseStatementList((l) => l === 'endwhile');
        if (!this.current() || this.peek() !== 'endwhile') {
            this.error(`Missing "endwhile" for "while" at line ${condLine}`);
        }
        this.advance();
        return { type: 'while', condition: cond, condLineNum: condLine, body };
    }

    // ---- For / Endfor ----
    parseFor() {
        const cur = this.current();
        let text = cur.text;
        const lower = cur.lower;
        // Remove "for" prefix and "do" suffix
        text = text.substring(lower.indexOf('for') + 3);
        const doIdx = text.toLowerCase().lastIndexOf(' do');
        if (doIdx !== -1) text = text.substring(0, doIdx);
        text = text.trim();

        let variable = '', start = '', end = '', step = '1';

        // Try "i from 1 to 10 [step 2]"
        const fromMatch = text.match(/^(.+?)\s+from\s+(.+?)\s+to\s+(.+?)(?:\s+step\s+(.+))?$/i);
        // Try "i = 1 to 10 [step 2]"
        const eqMatch = text.match(/^(.+?)\s*=\s*(.+?)\s+to\s+(.+?)(?:\s+step\s+(.+))?$/i);

        if (fromMatch) {
            variable = fromMatch[1].trim();
            start = fromMatch[2].trim();
            end = fromMatch[3].trim();
            if (fromMatch[4]) step = fromMatch[4].trim();
        } else if (eqMatch) {
            variable = eqMatch[1].trim();
            start = eqMatch[2].trim();
            end = eqMatch[3].trim();
            if (eqMatch[4]) step = eqMatch[4].trim();
        } else {
            variable = text;
        }

        const condLine = cur.lineNum;
        this.advance();

        const body = this.parseStatementList((l) => l === 'endfor');
        if (!this.current() || this.peek() !== 'endfor') {
            this.error(`Missing "endfor" for "for" at line ${condLine}`);
        }
        this.advance();
        return { type: 'for', variable, start, end, step, condLineNum: condLine, body };
    }

    // ---- Repeat / Until ----
    parseRepeat() {
        const startLine = this.current().lineNum;
        this.advance();

        const body = this.parseStatementList((l) => l.startsWith('until'));
        if (!this.current() || !this.peek().startsWith('until')) {
            this.error(`Missing "until" for "repeat" at line ${startLine}`);
        }

        const untilCur = this.current();
        let cond = untilCur.text;
        cond = cond.substring(cond.toLowerCase().indexOf('until') + 5).trim();
        this.advance();
        return { type: 'repeat', condition: cond, condLineNum: untilCur.lineNum, body, startLine };
    }

    // ---- Switch / Case / Default / Endswitch ----
    parseSwitch() {
        const cur = this.current();
        let expr = cur.text;
        expr = expr.substring(expr.toLowerCase().indexOf('switch') + 6).trim();
        const switchLine = cur.lineNum;
        this.advance();

        const cases = [];
        while (this.pos < this.lines.length) {
            const l = this.peek();
            if (l === 'endswitch') break;

            if (l.startsWith('case ')) {
                let val = this.current().text.substring(5).trim();
                if (val.endsWith(':')) val = val.slice(0, -1).trim();
                this.advance();

                const caseBody = this.parseStatementList(
                    (l) => l.startsWith('case ') || l.startsWith('default') || l === 'endswitch'
                );
                cases.push({ value: val, body: caseBody, isDefault: false });
            } else if (l === 'default' || l === 'default:') {
                this.advance();
                const defBody = this.parseStatementList((l) => l === 'endswitch');
                cases.push({ value: 'default', body: defBody, isDefault: true });
            } else {
                this.error(`Expected "case", "default", or "endswitch" but got "${this.current().text}"`,
                    this.current().lineNum);
            }
        }

        if (!this.current() || this.peek() !== 'endswitch') {
            this.error(`Missing "endswitch" for "switch" at line ${switchLine}`);
        }
        this.advance();
        return { type: 'switch', expression: expr, cases, switchLineNum: switchLine };
    }
}

class ParseError extends Error {
    constructor(message, lineNum) {
        super(message);
        this.lineNum = lineNum;
    }
}


// =============================================================
// CFG BUILDER — AST → Control Flow Graph (nodes + edges)
// =============================================================
class CFGBuilder {
    constructor() {
        this.nodes = [];
        this.edges = [];
        this._id = 0;
    }

    _createNode(type, label, lineNum) {
        const id = `n${this._id++}`;
        const node = { id, type, label, lineNum };
        this.nodes.push(node);
        return node;
    }

    _addEdge(sourceId, targetId, label = '') {
        // Avoid duplicate edges
        const exists = this.edges.some(e => e.source === sourceId && e.target === targetId && e.label === label);
        if (!exists) {
            this.edges.push({ source: sourceId, target: targetId, label });
        }
    }

    build(ast) {
        this.nodes = [];
        this.edges = [];
        this._id = 0;

        const startNode = this._createNode('terminal', 'START');
        const endNode = this._createNode('terminal', 'END');

        const lastNode = this._processStatements(ast.body, startNode, '');
        this._addEdge(lastNode.id, endNode.id);

        return { nodes: this.nodes, edges: this.edges };
    }

    _processStatements(statements, entryNode, entryLabel) {
        let currentNode = entryNode;
        let currentLabel = entryLabel;

        for (const stmt of statements) {
            switch (stmt.type) {
                case 'statement': {
                    const node = this._createNode('process', stmt.text, stmt.lineNum);
                    this._addEdge(currentNode.id, node.id, currentLabel);
                    currentLabel = '';
                    currentNode = node;
                    break;
                }

                case 'if': {
                    const condNode = this._createNode('decision', stmt.condition, stmt.condLineNum);
                    this._addEdge(currentNode.id, condNode.id, currentLabel);
                    currentLabel = '';

                    const mergeNode = this._createNode('junction', '');

                    // True branch
                    if (stmt.thenBody.length > 0) {
                        const lastThen = this._processStatements(stmt.thenBody, condNode, 'True');
                        this._addEdge(lastThen.id, mergeNode.id);
                    } else {
                        this._addEdge(condNode.id, mergeNode.id, 'True');
                    }

                    // False branch
                    if (stmt.elseBody.length > 0) {
                        const lastElse = this._processStatements(stmt.elseBody, condNode, 'False');
                        this._addEdge(lastElse.id, mergeNode.id);
                    } else {
                        this._addEdge(condNode.id, mergeNode.id, 'False');
                    }

                    currentNode = mergeNode;
                    break;
                }

                case 'while': {
                    const condNode = this._createNode('decision', stmt.condition, stmt.condLineNum);
                    this._addEdge(currentNode.id, condNode.id, currentLabel);
                    currentLabel = '';

                    // True branch: body → back to condition
                    if (stmt.body.length > 0) {
                        const lastBody = this._processStatements(stmt.body, condNode, 'True');
                        this._addEdge(lastBody.id, condNode.id);
                    } else {
                        this._addEdge(condNode.id, condNode.id, 'True');
                    }

                    // False: exit loop
                    const afterNode = this._createNode('junction', '');
                    this._addEdge(condNode.id, afterNode.id, 'False');
                    currentNode = afterNode;
                    break;
                }

                case 'for': {
                    // Init → Condition → Body → Increment → Condition (loop)
                    const initLabel = `${stmt.variable} ← ${stmt.start}`;
                    const initNode = this._createNode('process', initLabel, stmt.condLineNum);
                    this._addEdge(currentNode.id, initNode.id, currentLabel);
                    currentLabel = '';

                    const condLabel = `${stmt.variable} ≤ ${stmt.end}`;
                    const condNode = this._createNode('decision', condLabel, stmt.condLineNum);
                    this._addEdge(initNode.id, condNode.id);

                    const incrLabel = `${stmt.variable} ← ${stmt.variable} + ${stmt.step}`;

                    if (stmt.body.length > 0) {
                        const lastBody = this._processStatements(stmt.body, condNode, 'True');
                        const incrNode = this._createNode('process', incrLabel);
                        this._addEdge(lastBody.id, incrNode.id);
                        this._addEdge(incrNode.id, condNode.id);
                    } else {
                        const incrNode = this._createNode('process', incrLabel);
                        this._addEdge(condNode.id, incrNode.id, 'True');
                        this._addEdge(incrNode.id, condNode.id);
                    }

                    const afterNode = this._createNode('junction', '');
                    this._addEdge(condNode.id, afterNode.id, 'False');
                    currentNode = afterNode;
                    break;
                }

                case 'repeat': {
                    // Body executes first, then condition is checked
                    const loopEntry = this._createNode('junction', '');
                    this._addEdge(currentNode.id, loopEntry.id, currentLabel);
                    currentLabel = '';

                    let lastBody;
                    if (stmt.body.length > 0) {
                        lastBody = this._processStatements(stmt.body, loopEntry, '');
                    } else {
                        lastBody = loopEntry;
                    }

                    const condNode = this._createNode('decision', stmt.condition, stmt.condLineNum);
                    this._addEdge(lastBody.id, condNode.id);

                    // True → exit loop (condition met, stop repeating)
                    const afterNode = this._createNode('junction', '');
                    this._addEdge(condNode.id, afterNode.id, 'True');

                    // False → loop back (condition not met, keep repeating)
                    this._addEdge(condNode.id, loopEntry.id, 'False');

                    currentNode = afterNode;
                    break;
                }

                case 'switch': {
                    const condNode = this._createNode('decision', stmt.expression, stmt.switchLineNum);
                    this._addEdge(currentNode.id, condNode.id, currentLabel);
                    currentLabel = '';

                    const mergeNode = this._createNode('junction', '');

                    for (const c of stmt.cases) {
                        const label = c.isDefault ? 'default' : c.value;
                        if (c.body.length > 0) {
                            const lastCase = this._processStatements(c.body, condNode, label);
                            this._addEdge(lastCase.id, mergeNode.id);
                        } else {
                            this._addEdge(condNode.id, mergeNode.id, label);
                        }
                    }

                    // If no default case, add a direct path to merge
                    if (!stmt.cases.some(c => c.isDefault)) {
                        this._addEdge(condNode.id, mergeNode.id, 'default');
                    }

                    currentNode = mergeNode;
                    break;
                }
            }
        }

        return currentNode;
    }
}


// =============================================================
// RENDERER — Cytoscape.js graph rendering
// =============================================================
class Renderer {
    constructor(containerId) {
        this.containerId = containerId;
        this.cy = null;
    }

    render(cfg) {
        const elements = [];

        // Nodes
        for (const node of cfg.nodes) {
            elements.push({
                group: 'nodes',
                data: {
                    id: node.id,
                    label: node.label || '',
                    nodeType: node.type,
                    lineNum: node.lineNum || null,
                }
            });
        }

        // Edges
        for (const edge of cfg.edges) {
            elements.push({
                group: 'edges',
                data: {
                    id: `${edge.source}-${edge.target}-${edge.label}`,
                    source: edge.source,
                    target: edge.target,
                    label: edge.label || '',
                }
            });
        }

        // Destroy old instance
        if (this.cy) this.cy.destroy();

        this.cy = cytoscape({
            container: document.getElementById(this.containerId),
            elements,
            style: this._getStyle(),
            layout: {
                name: 'dagre',
                rankDir: 'TB',
                nodeSep: 60,
                rankSep: 70,
                edgeSep: 25,
                ranker: 'network-simplex',
                padding: 40,
                fit: true,
                animate: !Renderer.reducedMotion,
                animationDuration: 300,
            },
            minZoom: 0.2,
            maxZoom: 3,
            wheelSensitivity: 0.3,
        });

        // Hover feedback: the canvas is interactive, so it should say so.
        this.cy.on('mouseover', 'node, edge', (e) => {
            e.target.addClass('hover');
            this.cy.container().style.cursor = 'pointer';
        });
        this.cy.on('mouseout', 'node, edge', (e) => {
            e.target.removeClass('hover');
            this.cy.container().style.cursor = '';
        });

        if (Renderer.reducedMotion) return;

        // Staggered reveal follows the graph's own reading order: nodes settle,
        // then the edges that connect them. Driven by the stylesheet's opacity
        // transition — cy.animate() on opacity is a no-op in cytoscape 3.28.
        const nodes = this.cy.nodes();
        const edges = this.cy.edges();
        this.cy.elements().style('opacity', 0);

        nodes.forEach((node, i) => setTimeout(() => node.style('opacity', 1), i * 30));
        edges.forEach((edge, i) => setTimeout(() => edge.style('opacity', 1), i * 24 + 120));

        // The graph must never be left invisible if timers are throttled
        // (background tab, headless render). Sweep everything visible at the end.
        const settled = nodes.length * 30 + edges.length * 24 + 500;
        clearTimeout(this._revealGuard);
        this._revealGuard = setTimeout(() => {
            if (this.cy) this.cy.elements().style('opacity', 1);
        }, settled);
    }

    updateTheme() {
        if (this.cy) {
            this.cy.style(this._getStyle());
        }
    }

    /**
     * Single source of truth for graph colour. Shared by the live canvas and
     * both exporters so a PNG/SVG always matches what is on screen.
     * Hues are the app's semantic set: green = terminal, blue = process,
     * amber = decision. Nothing else in the UI is allowed to use them.
     */
    static palette(isDark) {
        return isDark ? {
            canvasBg:   '#0e1013',
            terminalBg: '#0f2a20', terminalBorder: '#34d399', terminalText: '#86efc5',
            processBg:  '#131f33', processBorder:  '#60a5fa', processText:  '#a8cbfb',
            decisionBg: '#2a2010', decisionBorder: '#fbbf24', decisionText: '#f5d383',
            junctionBg: '#343941', junctionBorder: '#4b515b',
            edgeLine:   '#4b515b', edgeTextBg:     '#0e1013', edgeText:     '#a8aeb9',
            trueColor:  '#4ade80', falseColor:     '#f87171',
        } : {
            canvasBg:   '#f7f8fa',
            terminalBg: '#e8f5ef', terminalBorder: '#059669', terminalText: '#04503a',
            processBg:  '#e9eef8', processBorder:  '#2563eb', processText:  '#17325f',
            decisionBg: '#fbf1e0', decisionBorder: '#d97706', decisionText: '#6b3d05',
            junctionBg: '#cdd1d9', junctionBorder: '#9aa1ad',
            edgeLine:   '#9aa1ad', edgeTextBg:     '#f7f8fa', edgeText:     '#4a4f58',
            trueColor:  '#16a34a', falseColor:     '#dc2626',
        };
    }

    // Cytoscape rejects quoted family names and CSS-wide generics like
    // system-ui, silently falling back to Helvetica. Keep these unquoted.
    static get uiFont()   { return 'Geist, sans-serif'; }
    static get monoFont() { return 'Geist Mono, monospace'; }

    static get reducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    _getStyle() {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        
        const colors = Renderer.palette(isDark);

        const revealMs = Renderer.reducedMotion ? 0 : 220;

        return [
            // -- Reveal transition (drives the staggered entrance) --
            {
                selector: 'node, edge',
                style: {
                    'transition-property': 'opacity',
                    'transition-duration': `${revealMs}ms`,
                    'transition-timing-function': 'ease-out',
                }
            },
            // -- Terminal nodes (START / END) --
            {
                selector: 'node[nodeType="terminal"]',
                style: {
                    'shape': 'round-rectangle',
                    'background-color': colors.terminalBg,
                    'border-color': colors.terminalBorder,
                    'border-width': 1.5,
                    'label': 'data(label)',
                    'text-valign': 'center',
                    'text-halign': 'center',
                    'color': colors.terminalText,
                    'font-size': 12,
                    'font-weight': 600,
                    'font-family': Renderer.uiFont,
                    'width': 92,
                    'height': 34,
                    'text-margin-y': 0,
                }
            },
            // -- Process nodes --
            {
                selector: 'node[nodeType="process"]',
                style: {
                    'shape': 'round-rectangle',
                    'background-color': colors.processBg,
                    'border-color': colors.processBorder,
                    'border-width': 1.5,
                    'label': 'data(label)',
                    'text-valign': 'center',
                    'text-halign': 'center',
                    'color': colors.processText,
                    'font-size': 12,
                    'font-family': Renderer.monoFont,
                    'width': 'label',
                    'height': 'label',
                    'padding': 16,
                    'text-wrap': 'wrap',
                    'text-max-width': 220,
                }
            },
            // -- Decision nodes --
            {
                selector: 'node[nodeType="decision"]',
                style: {
                    'shape': 'diamond',
                    'background-color': colors.decisionBg,
                    'border-color': colors.decisionBorder,
                    'border-width': 1.5,
                    'label': 'data(label)',
                    'text-valign': 'center',
                    'text-halign': 'center',
                    'color': colors.decisionText,
                    'font-size': 12,
                    'font-family': Renderer.monoFont,
                    'font-weight': 500,
                    'width': 'label',
                    'height': 'label',
                    'padding': 35,
                    'text-wrap': 'wrap',
                    'text-max-width': 160,
                }
            },
            // -- Junction nodes --
            {
                selector: 'node[nodeType="junction"]',
                style: {
                    'shape': 'ellipse',
                    'background-color': colors.junctionBg,
                    'border-color': colors.junctionBorder,
                    'border-width': 1,
                    'width': 10,
                    'height': 10,
                    'label': '',
                }
            },
            // -- Default edge --
            {
                selector: 'edge',
                style: {
                    'width': 1.5,
                    'line-color': colors.edgeLine,
                    'target-arrow-color': colors.edgeLine,
                    'target-arrow-shape': 'triangle',
                    'arrow-scale': 1,
                    'curve-style': 'bezier',
                    'label': 'data(label)',
                    'font-size': 10,
                    'font-weight': 500,
                    'font-family': Renderer.uiFont,
                    'color': colors.edgeText,
                    'text-background-color': colors.edgeTextBg,
                    'text-background-opacity': 0.92,
                    'text-background-padding': '3px',
                    'text-background-shape': 'roundrectangle',
                    'text-rotation': 'autorotate',
                }
            },
            // -- True edges --
            {
                selector: 'edge[label="True"]',
                style: {
                    'line-color': colors.trueColor,
                    'target-arrow-color': colors.trueColor,
                    'color': colors.trueColor,
                }
            },
            // -- False edges --
            {
                selector: 'edge[label="False"]',
                style: {
                    'line-color': colors.falseColor,
                    'target-arrow-color': colors.falseColor,
                    'color': colors.falseColor,
                }
            },
            // -- Interaction states --
            {
                selector: 'node.hover',
                style: {
                    'border-width': 2.5,
                    'overlay-color': colors.edgeText,
                    'overlay-opacity': 0.05,
                    'overlay-padding': 4,
                }
            },
            {
                selector: 'node:active',
                style: { 'overlay-opacity': 0.12, 'overlay-color': colors.edgeText }
            },
            {
                selector: 'edge.hover',
                style: { 'width': 2.5 }
            },
        ];
    }

    clear() {
        clearTimeout(this._revealGuard);
        if (this.cy) { this.cy.destroy(); this.cy = null; }
    }

    fit()     { if (this.cy) this.cy.fit(null, 40); }
    zoomIn()  { if (this.cy) this.cy.zoom({ level: this.cy.zoom() * 1.3, renderedPosition: this._center() }); }
    zoomOut() { if (this.cy) this.cy.zoom({ level: this.cy.zoom() / 1.3, renderedPosition: this._center() }); }
    _center() {
        const c = document.getElementById(this.containerId);
        return { x: c.clientWidth / 2, y: c.clientHeight / 2 };
    }

    exportPNG() {
        if (!this.cy) return null;
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const c = Renderer.palette(isDark);
        return this.cy.png({ output: 'blob', bg: c.canvasBg, scale: 2.5, full: true });
    }

    exportSVG() {
        if (!this.cy) return null;
        // Build SVG from node/edge data + positions
        const bb = this.cy.elements().boundingBox();
        const pad = 60;
        const W = Math.ceil(bb.w + pad * 2);
        const H = Math.ceil(bb.h + pad * 2);
        const ox = -bb.x1 + pad;
        const oy = -bb.y1 + pad;

        const esc = (s) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

        // Export follows the active theme; a light-mode graph must not export dark.
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const c = Renderer.palette(isDark);

        let svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>text{font-family:'Geist',system-ui,sans-serif}text.mono{font-family:'Geist Mono',ui-monospace,monospace}</style>
<rect width="100%" height="100%" fill="${c.canvasBg}"/>
<defs>
  <marker id="ah" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto"><polygon points="0 0,10 3.5,0 7" fill="${c.edgeLine}"/></marker>
  <marker id="aht" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto"><polygon points="0 0,10 3.5,0 7" fill="${c.trueColor}"/></marker>
  <marker id="ahf" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto"><polygon points="0 0,10 3.5,0 7" fill="${c.falseColor}"/></marker>
</defs>\n`;

        // Draw edges
        this.cy.edges().forEach(edge => {
            const sp = edge.source().position();
            const tp = edge.target().position();
            const label = edge.data('label') || '';
            let color = c.edgeLine, marker = 'ah';
            if (label === 'True') { color = c.trueColor; marker = 'aht'; }
            else if (label === 'False') { color = c.falseColor; marker = 'ahf'; }

            const x1 = sp.x + ox, y1 = sp.y + oy, x2 = tp.x + ox, y2 = tp.y + oy;
            svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="1.5" marker-end="url(#${marker})"/>\n`;
            if (label) {
                const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
                const lblColor = label === 'True' ? c.trueColor : label === 'False' ? c.falseColor : c.edgeText;
                svg += `<rect x="${mx-18}" y="${my-10}" width="36" height="15" rx="3" fill="${c.edgeTextBg}" opacity="0.92"/>\n`;
                svg += `<text x="${mx}" y="${my}" text-anchor="middle" fill="${lblColor}" font-size="10" font-weight="500">${esc(label)}</text>\n`;
            }
        });

        // Draw nodes
        this.cy.nodes().forEach(node => {
            const p = node.position();
            const w = node.width(), h = node.height();
            const x = p.x + ox, y = p.y + oy;
            const label = node.data('label') || '';
            const nt = node.data('nodeType');

            if (nt === 'terminal') {
                svg += `<rect x="${x - w/2}" y="${y - h/2}" width="${w}" height="${h}" rx="10" fill="${c.terminalBg}" stroke="${c.terminalBorder}" stroke-width="1.5"/>\n`;
                svg += `<text x="${x}" y="${y + 4}" text-anchor="middle" fill="${c.terminalText}" font-size="12" font-weight="600" letter-spacing="0.6">${esc(label)}</text>\n`;
            } else if (nt === 'process') {
                svg += `<rect x="${x - w/2}" y="${y - h/2}" width="${w}" height="${h}" rx="6" fill="${c.processBg}" stroke="${c.processBorder}" stroke-width="1.5"/>\n`;
                svg += `<text x="${x}" y="${y + 4}" text-anchor="middle" fill="${c.processText}" font-size="12" class="mono">${esc(label)}</text>\n`;
            } else if (nt === 'decision') {
                svg += `<polygon points="${x},${y - h/2} ${x + w/2},${y} ${x},${y + h/2} ${x - w/2},${y}" fill="${c.decisionBg}" stroke="${c.decisionBorder}" stroke-width="1.5"/>\n`;
                svg += `<text x="${x}" y="${y + 4}" text-anchor="middle" fill="${c.decisionText}" font-size="12" font-weight="500" class="mono">${esc(label)}</text>\n`;
            } else if (nt === 'junction') {
                svg += `<circle cx="${x}" cy="${y}" r="5" fill="${c.junctionBg}" stroke="${c.junctionBorder}" stroke-width="1"/>\n`;
            }
        });

        svg += '</svg>';
        return svg;
    }

    getStats() {
        if (!this.cy) return null;
        return {
            nodes: this.cy.nodes().length,
            edges: this.cy.edges().length,
        };
    }
}


// =============================================================
// EXAMPLE PROGRAMS
// =============================================================
const EXAMPLES = {
    'simple-if': {
        name: 'Simple If-Else',
        code: `read(a)
read(b)
if a > b then
    print("a is greater")
else
    print("b is greater or equal")
endif`
    },

    'nested-if': {
        name: 'Nested If-Else',
        code: `read(x)
if x > 0 then
    if x > 100 then
        print("Very large")
    else
        print("Positive")
    endif
else
    if x = 0 then
        print("Zero")
    else
        print("Negative")
    endif
endif`
    },

    'while-loop': {
        name: 'While Loop',
        code: `read(n)
i ← 1
sum ← 0
while i <= n do
    sum ← sum + i
    i ← i + 1
endwhile
print(sum)`
    },

    'for-loop': {
        name: 'For Loop',
        code: `read(n)
sum ← 0
for i from 1 to n do
    sum ← sum + i
endfor
print(sum)`
    },

    'repeat-until': {
        name: 'Repeat-Until',
        code: `sum ← 0
repeat
    read(x)
    sum ← sum + x
until x = 0
print(sum)`
    },

    'switch-case': {
        name: 'Switch-Case',
        code: `read(grade)
switch grade
case 'A':
    print("Excellent")
case 'B':
    print("Good")
case 'C':
    print("Average")
default:
    print("Below Average")
endswitch`
    },

    'complex': {
        name: 'Complex Program',
        code: `read(n)
if n > 0 then
    sum ← 0
    for i from 1 to n do
        if i % 2 = 0 then
            sum ← sum + i
        endif
    endfor
    print(sum)
else
    print("Invalid number")
endif`
    },
};


// =============================================================
// APP CONTROLLER
// =============================================================
class App {
    constructor() {
        // DOM elements
        this.editor       = document.getElementById('codeEditor');
        this.lineNumbers  = document.getElementById('lineNumbers');
        this.exampleSelect = document.getElementById('exampleSelect');
        this.generateBtn  = document.getElementById('generateBtn');
        this.exportPngBtn = document.getElementById('exportPng');
        this.exportSvgBtn = document.getElementById('exportSvg');
        this.zoomInBtn    = document.getElementById('zoomInBtn');
        this.zoomOutBtn   = document.getElementById('zoomOutBtn');
        this.fitBtn       = document.getElementById('fitBtn');
        this.statusBar    = document.getElementById('statusBar');
        this.statusDot    = document.getElementById('statusDot');
        this.statusText   = document.getElementById('statusText');
        this.helpToggle   = document.getElementById('helpToggle');
        this.helpPanel    = document.getElementById('helpPanel');
        this.placeholder  = document.getElementById('graphPlaceholder');
        this.divider      = document.getElementById('panelDivider');
        this.editorPanel  = document.getElementById('editorPanel');
        this.activeLineBg = document.getElementById('activeLineBg');

        this.renderer = new Renderer('cy');
        this._debounceTimer = null;
    }

    init() {
        // Generate
        this.generateBtn.addEventListener('click', () => this.generate());

        // Example selector
        this.exampleSelect.addEventListener('change', (e) => {
            const key = e.target.value;
            if (key && EXAMPLES[key]) {
                this.editor.value = EXAMPLES[key].code;
                this._updateLineNumbers();
                this.generate();
                this.exampleSelect.value = '';
            }
        });

        // Export buttons
        this.exportPngBtn.addEventListener('click', () => this._exportPNG());
        this.exportSvgBtn.addEventListener('click', () => this._exportSVG());

        // Zoom controls
        this.zoomInBtn.addEventListener('click', () => this.renderer.zoomIn());
        this.zoomOutBtn.addEventListener('click', () => this.renderer.zoomOut());
        this.fitBtn.addEventListener('click', () => this.renderer.fit());

        // Help toggle
        this.helpToggle.addEventListener('click', () => {
            const open = this.helpPanel.classList.toggle('open');
            this.helpToggle.classList.toggle('active', open);
            this.helpToggle.setAttribute('aria-expanded', String(open));
        });

        // Editor events
        this.editor.addEventListener('input', () => {
            this._updateLineNumbers();
            this._autoGenerate();
        });
        this.editor.addEventListener('scroll', () => {
            this.lineNumbers.scrollTop = this.editor.scrollTop;
            if (this.activeLineBg) {
                this.activeLineBg.style.transform = `translateY(-${this.editor.scrollTop}px)`;
            }
        });
        this.editor.addEventListener('click', () => this._highlightActiveLine());
        this.editor.addEventListener('keyup', () => this._highlightActiveLine());
        this.editor.addEventListener('focus', () => this._highlightActiveLine());
        // Tab key support
        this.editor.addEventListener('keydown', (e) => {
            if (e.key === 'Tab') {
                e.preventDefault();
                const start = this.editor.selectionStart;
                const end = this.editor.selectionEnd;
                this.editor.value = this.editor.value.substring(0, start) + '    ' + this.editor.value.substring(end);
                this.editor.selectionStart = this.editor.selectionEnd = start + 4;
                this._updateLineNumbers();
            }
            // Ctrl+Enter to generate
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                this.generate();
            }
        });

        // Resizable divider
        this._initDivider();

        // Line numbers
        this._updateLineNumbers();

        // Load default example
        this.editor.value = EXAMPLES['simple-if'].code;
        this._updateLineNumbers();
        // Auto-generate after a short delay for initial load
        setTimeout(() => this.generate(), 300);
    }

    generate() {
        const code = this.editor.value.trim();
        if (!code) {
            this._setStatus('Enter some pseudo-code first', 'error');
            return;
        }

        const startTime = performance.now();

        try {
            // Parse
            const parser = new Parser(code);
            const ast = parser.parse();

            // Build CFG
            const builder = new CFGBuilder();
            const cfg = builder.build(ast);

            // Render
            if (this.placeholder) this.placeholder.classList.add('hidden');
            this.renderer.render(cfg);

            const elapsed = (performance.now() - startTime).toFixed(0);
            const stats = this.renderer.getStats();
            this._setStatus(
                `Generated CFG — ${stats.nodes} nodes, ${stats.edges} edges (${elapsed}ms)`,
                'success'
            );
        } catch (err) {
            if (err instanceof ParseError) {
                this._setStatus(`Error (line ${err.lineNum}): ${err.message}`, 'error');
            } else {
                this._setStatus(`Error: ${err.message}`, 'error');
                console.error(err);
            }
        }
    }

    _autoGenerate() {
        clearTimeout(this._debounceTimer);
        this._debounceTimer = setTimeout(() => this.generate(), 800);
    }

    _updateLineNumbers() {
        const count = this.editor.value.split('\n').length;
        let html = '';
        for (let i = 1; i <= count; i++) {
            html += `<span>${i}</span>`;
        }
        this.lineNumbers.innerHTML = html;
        this._highlightActiveLine();
    }

    _highlightActiveLine() {
        const text = this.editor.value;
        const pos = this.editor.selectionStart;
        const lineIndex = text.substr(0, pos).split('\n').length - 1;
        
        const spans = this.lineNumbers.querySelectorAll('span');
        spans.forEach((span, idx) => {
            span.classList.toggle('active', idx === lineIndex);
        });

        if (this.activeLineBg) {
            // Measured, not hard-coded: the highlight tracks whatever the
            // stylesheet sets for editor font-size / line-height / padding.
            const cs = getComputedStyle(this.editor);
            const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.65;
            const padTop = parseFloat(cs.paddingTop) || 0;
            this.activeLineBg.style.display = 'block';
            this.activeLineBg.style.height = `${lh}px`;
            this.activeLineBg.style.top = `${padTop + lineIndex * lh}px`;
        }
    }

    _setStatus(msg, type) {
        this.statusText.textContent = msg;
        this.statusDot.className = 'status-dot ' + (type || 'ready');
        this.statusBar?.classList.toggle('error', type === 'error');
    }

    _exportPNG() {
        const blob = this.renderer.exportPNG();
        if (!blob) {
            this._setStatus('Generate a graph first before exporting', 'error');
            return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'control_flow_graph.png';
        a.click();
        URL.revokeObjectURL(url);
        this._setStatus('Exported as PNG', 'success');
    }

    _exportSVG() {
        const svgContent = this.renderer.exportSVG();
        if (!svgContent) {
            this._setStatus('Generate a graph first before exporting', 'error');
            return;
        }
        const blob = new Blob([svgContent], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'control_flow_graph.svg';
        a.click();
        URL.revokeObjectURL(url);
        this._setStatus('Exported as SVG', 'success');
    }

    _initDivider() {
        let startX, startWidth;

        const onMouseMove = (e) => {
            const diff = e.clientX - startX;
            const newWidth = Math.max(250, Math.min(startWidth + diff, window.innerWidth - 350));
            this.editorPanel.style.width = newWidth + 'px';
            this.divider.classList.add('dragging');
        };

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            this.divider.classList.remove('dragging');
            // Re-fit graph after resize
            setTimeout(() => this.renderer.fit(), 100);
        };

        this.divider.addEventListener('mousedown', (e) => {
            startX = e.clientX;
            startWidth = this.editorPanel.offsetWidth;
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        });
    }
}


// =============================================================
// THEME MANAGER
// =============================================================
class ThemeManager {
    constructor(renderer) {
        this.renderer = renderer;
        this.themeToggleBtn = document.getElementById('themeToggleBtn');
        this.sunIcon = document.getElementById('sunIcon');
        this.moonIcon = document.getElementById('moonIcon');
        
        // Respect the OS preference until the user makes an explicit choice.
        const stored = localStorage.getItem('cfg_theme');
        this.currentTheme = stored
            || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
        this.applyTheme(this.currentTheme);
        
        if (this.themeToggleBtn) {
            this.themeToggleBtn.addEventListener('click', () => this.toggleTheme());
        }
    }
    
    toggleTheme() {
        this.currentTheme = this.currentTheme === 'light' ? 'dark' : 'light';
        localStorage.setItem('cfg_theme', this.currentTheme);
        this.applyTheme(this.currentTheme);
    }
    
    applyTheme(theme) {
        const dark = theme === 'dark';
        if (dark) document.documentElement.setAttribute('data-theme', 'dark');
        else document.documentElement.removeAttribute('data-theme');

        // `el.hidden = x` is an HTMLElement-only IDL property; on SVG elements it
        // silently becomes a JS expando. Toggle the real attribute instead.
        if (this.sunIcon)  this.sunIcon.toggleAttribute('hidden', !dark);
        if (this.moonIcon) this.moonIcon.toggleAttribute('hidden', dark);

        if (this.themeToggleBtn) {
            const label = `Switch to ${dark ? 'light' : 'dark'} theme`;
            this.themeToggleBtn.setAttribute('aria-label', label);
            this.themeToggleBtn.setAttribute('title', label);
        }
        if (this.renderer) {
            this.renderer.updateTheme();
        }
    }
}

// =============================================================
// INITIALIZE
// =============================================================
document.addEventListener('DOMContentLoaded', () => {
    const app = new App();
    app.init();
    new ThemeManager(app.renderer);
});
