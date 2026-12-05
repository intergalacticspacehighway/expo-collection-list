import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';

// Item counters for the e2e tests. The "Item counters" switch at the bottom of the home screen turns
// them on. An example reads the value when it opens.
let enabled = false;
// Items that are mounted now, and items mounted since the example opened.
let alive = 0;
let mounted = 0;

export function setStatsEnabled(value: boolean) {
  enabled = value;
}

export function isStatsEnabled(): boolean {
  return enabled;
}

function Counted({ children }: { children: ReactNode }) {
  useEffect(() => {
    alive++;
    mounted++;
    return () => {
      alive--;
    };
  }, []);
  return children;
}

/** Wraps a `renderItem` so that the stats count its items. Returns `renderItem` when stats are off. */
export function countItems<A>(renderItem: (info: A) => ReactNode): (info: A) => ReactNode {
  if (!enabled) {
    return renderItem;
  }
  return (info) => <Counted>{renderItem(info)}</Counted>;
}

/** Shows the counters at the bottom of the screen, so that a test can read them. */
export function StatsOverlay() {
  const [, setTick] = useState(0);
  useEffect(() => {
    mounted = alive;
    const id = setInterval(() => setTick((tick) => tick + 1), 250);
    return () => clearInterval(id);
  }, []);
  return (
    <Text pointerEvents="none" style={styles.stats} testID="stats">
      {`alive=${alive} mounted=${mounted}`}
    </Text>
  );
}

const styles = StyleSheet.create({
  stats: {
    backgroundColor: 'rgba(0,0,0,0.6)',
    bottom: 0,
    color: 'white',
    fontSize: 11,
    left: 0,
    padding: 2,
    position: 'absolute',
  },
});
