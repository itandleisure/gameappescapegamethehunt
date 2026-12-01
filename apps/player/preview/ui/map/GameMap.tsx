import { StyleSheet, Text, View } from 'react-native';
import RealMap from '../../../src/ui/map/GameMap.web';
import type { GameMapProps } from '../../../src/ui/map/types';
import { currentScene } from '../../scenes';

/**
 * Schermvoorbeeld: een grijs vlak in plaats van de kaart (die is in de browser
 * zonder internet niet te testen). Met ?realmap=1 de echte webkaart, voor de
 * schermafbeeldingen in de stores (scripts/store-screens.mjs, met internet).
 */
export default function GameMap(props: GameMapProps) {
  if (currentScene().realMap) return <RealMap {...props} />;
  return (
    <View style={styles.map} testID="kaart">
      <Text style={styles.text}>{`Kaart (${props.markers.length} markeringen)`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1, backgroundColor: '#3a4048', alignItems: 'center', justifyContent: 'center' },
  text: { color: '#d0d4d8' },
});
