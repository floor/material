import * as React from "react";
import { Search } from "lucide-react";
import { Button } from "material/react";

const Provider = React.createContext(null);
const Glyph = React.forwardRef(({ slot }, ref) => {
  const id = React.useContext(Provider);
  if (!id) throw new Error("Missing glyph provider");
  return <Search id={id} ref={ref} slot={slot} aria-hidden="true" />;
});
const Dropped = () => <Search aria-hidden="true" />;

export function App({ markup, ready, glyphRef }) {
  const [updated, setUpdated] = React.useState(false);
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => {
    ready?.({ setUpdated, setBroken });
  }, []);
  const size = updated ? "l" : "s";
  const label = updated ? "Find" : "Search";
  return <Provider.Provider value="provider-glyph">
    <Button id="plain" size={size}>{label}</Button>
    <Button id="markup" size={size} icon={markup}>{label}</Button>
    <Button id="live" size={size} icon={<Search strokeWidth={updated ? 3 : 2} aria-hidden="true" />}>{label}</Button>
    <Button id="provider" icon={<Glyph ref={glyphRef} />}>Search</Button>
    <Button id="fallback" label="Search" icon={<Search aria-hidden="true" />} />
    <Button id="only" ariaLabel="Search" icon={<Search aria-hidden="true" />} />
    <Button id="dropped" icon={broken ? <Dropped /> : <Search aria-hidden="true" />}>Search</Button>
  </Provider.Provider>;
}
