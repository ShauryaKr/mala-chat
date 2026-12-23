import { ComingSoon } from '@/components/coming-soon';
import { ReelsIcon } from '@/components/reels-icon';
import { Brand } from '@/constants/brand';

export default function Reels() {
  return <ComingSoon title="Reels" icon={<ReelsIcon size={44} color={Brand.accent} />} text="Short videos from everywhere and from near you." />;
}
