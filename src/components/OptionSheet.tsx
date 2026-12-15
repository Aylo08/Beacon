import { Text } from 'react-native';
import { makeStyles } from '../lib/theme';
import { OptionList, type Option } from './OptionList';
import { Sheet } from './Sheet';

export type { Option };

type Props = {
  visible: boolean;
  title: string;
  options: Option[];
  value: string;
  onSelect: (value: string) => void;
  onClose: () => void;
};

export function OptionSheet({ visible, title, options, value, onSelect, onClose }: Props) {
  const styles = useStyles();
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>{title}</Text>
      <OptionList style={styles.list} options={options} value={value} onSelect={onSelect} />
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  title: { fontSize: 16, fontWeight: '700', color: c.text, paddingHorizontal: 8, paddingBottom: 8 },
  list: { maxHeight: 420, flexShrink: 1 },
}));
