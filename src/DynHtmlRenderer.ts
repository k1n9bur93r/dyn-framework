import { DynRenderer, ParsedPlate, PlateObjItem, RenderUnit, PendingScript } from './types';
import { generateGUID } from './dynUtils';

export class DynHtmlRenderer implements DynRenderer<RenderUnit, HTMLElement> {

  render(parsed: ParsedPlate, record: any, recordIndices: number[], index: number): RenderUnit {
    // `x` in a token path resolves to the current loop iteration index — the
    // same value that just got pushed onto recordIndices in RenderPair.
    const currentIndex = index;

    // 1. Bind record to props (fresh copy per call)
    const props: Record<string, PlateObjItem> = {};
    for (const propertyString in parsed.tokenMap) {
      const source = parsed.tokenMap[propertyString];
      props[propertyString] = {
        value: source.value,
        isArray: false,
        arrayValues: [],
        recordIndexPath: source.recordIndexPath,
      };

      let result: any;
      if (propertyString === 'x') {
        // Bare {{x}} — print the current loop index as a number.
        result = currentIndex;
      } else {
        const properties = propertyString.split('.');
        let y = 0;
        result = record;
        for (let i = 0; i < properties.length;) {
          const property = properties[i];
          if (Array.isArray(result)) {
            if (property === 'x') {
              // {{items.x.id}} — pin to the current loop index.
              result = result[currentIndex];
              i++;
            } else if (/^\d+$/.test(property)) {
              // {{items.5.id}} — explicit numeric index.
              result = result[Number(property)];
              i++;
            } else {
              // {{items.id}} — implicit dereference using the ambient index
              // stack from enclosing dyn loops (legacy behaviour).
              result = result[recordIndices[y]];
              y++;
            }
          } else {
            result = result[property];
            i++;
          }
          if (result === undefined || result === null) {
            break;
          }
        }
      }
      if (Array.isArray(result)) {
        props[propertyString].arrayValues = result;
        props[propertyString].isArray = true;
      }
      props[propertyString].value = result;
    }

    // 2. Render template with bound values
    let output = parsed.template;
    Object.entries(props).forEach(([propName, propValue]) => {
      if (typeof propValue.value === 'object') {
        console.warn(
          `[Dyn] Cannot bind object value to plate token '{{${propName}}}'. ` +
          `The value of '${propName}' is ${JSON.stringify(propValue.value).slice(0, 80)}. ` +
          `Bind a primitive field instead, or flatten it in a shape= function first.`
        );
      }
      output = output.replace(
        new RegExp(`{{${propName}}}`, 'g'),
        propValue.isArray ? propValue.arrayValues[index] : propValue.value,
      );
    });

    // Check: props that resolved to undefined/null
    const unresolvedProps = Object.entries(props)
      .filter(([, v]) => v.value === undefined || v.value === null)
      .map(([k]) => k);
    if (unresolvedProps.length > 0) {
      console.warn(
        `[Dyn] ${unresolvedProps.length} token(s) could not be resolved: ` +
        `${unresolvedProps.map((t) => `{{${t}}}`).join(', ')}. ` +
        `Check that the record's shape= function produces these field names ` +
        `and that the template spells them correctly.`
      );
    }

    // Check: tokens still in the rendered string
    const remainingTokens = [...output.matchAll(/\{\{(\w+(?:\.\w+)*)\}\}/g)].map((m) => m[1]);
    if (remainingTokens.length > 0) {
      console.warn(
        `[Dyn] ${remainingTokens.length} token(s) were never registered and will appear verbatim: ` +
        `${remainingTokens.map((t) => `{{${t}}}`).join(', ')}. ` +
        `Check that each field name matches a record property (or one produced by the shape= function), ` +
        `and that each token appears inside an element's text — tokens that only appear in attributes ` +
        `are filled in but must still be declared somewhere in element text.`
      );
    }

    // 3. Extract script content
    const scriptMatch = output.match(/<script[^>]*>([\s\S]*?)<\/script>/i);
    const scriptContent = scriptMatch ? scriptMatch[1] : null;

    const guid = `${generateGUID()}#${index}`;

    return {
      output,
      guid,
      recordIndices: [...recordIndices],
      scriptContent,
      plateKey: parsed.plateKey,
    };
  }

  writeAll(host: HTMLElement, units: RenderUnit[], subDyns: HTMLElement[]): PendingScript[] {
    const parser = new DOMParser();
    const pendingScripts: PendingScript[] = [];

    for (const unit of units) {
      const doc = parser.parseFromString(unit.output, 'text/html');
      const body = doc.body;

      const updateRecordIndices = (root: HTMLElement) => {
        root.querySelectorAll('[recordIndex]').forEach((dyn) => {
          if (dyn instanceof HTMLElement && dyn.getAttribute('key') === unit.plateKey) {
            dyn.setAttribute('recordIndex', (dyn.getAttribute('recordIndex') || '').concat(unit.recordIndices.join(',')));
          }
        });
      };

      if (body.children.length === 1) {
        const plateCopyElement = body.children[0] as HTMLElement;
        plateCopyElement.id = unit.guid;
        updateRecordIndices(plateCopyElement);
        host.appendChild(plateCopyElement);
      } else {
        Array.from(body.children).forEach((child) => {
          if (child instanceof HTMLElement) {
            updateRecordIndices(child);
            host.appendChild(child);
          }
        });
      }

      if (unit.scriptContent) {
        pendingScripts.push({ content: unit.scriptContent, id: unit.guid });
      }
    }

    // Restore sub-dyn innerHTML — always LAST after all units are appended
    for (let index = 0; index < subDyns.length; index++) {
      host.querySelectorAll(`[plateindex="${index}"]`).forEach((dyn) => {
        if (dyn instanceof HTMLElement) {
          dyn.innerHTML = subDyns[index].innerHTML;
        }
      });
    }

    return pendingScripts;
  }
}
