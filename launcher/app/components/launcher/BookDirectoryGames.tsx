import {Disc3,Gamepad2,LayoutGrid,Monitor,Shapes,Swords} from 'lucide-react';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ComponentProps,type ReactElement} from 'react';
import {useLocale} from '../../i18n';
import {Popover, PopoverTrigger, PopoverContent} from '../../ui/popover';
import {BookGameRail, BookGameGroups, navigateBookGroups, type BookRailGroup} from './BookGameRail';
import {useBookDisclosures} from './use-book-disclosures';
import {useListLayoutMotion} from '../../ui/use-list-layout-motion';
import {compareWorkNumbers,createLibraryProducts,groupMultiplayerWorks,multiplayerGroupLabelKey,type LibraryProduct,type MultiplayerGroup} from './products';
import type {ProductId} from '../../../src/contracts/product-catalog.mts';
import {BOOK_PREFERENCES_EVENT,readBookPreference,writeBookPreference,stringArray} from './book-preferences';
import type {RoomCounts} from '../directory/directory-room-filter';
import {startLobbySelection} from './lobby-selection';
import './book-game-strip.css';
import './directory-page.css';

export const groupIcons = {versus:Swords, original:Monitor, fighting:Gamepad2, pc98:Disc3, doujin:Shapes};
const defaultDisclosures = {versus: true, fighting: true, original: true, pc98: true, doujin: true};

export function orderedDirectoryGames(products: readonly LibraryProduct[], favorites: readonly string[]) {
  return products.filter(product => !product.hidden)
    .sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)) || compareWorkNumbers(a, b));
}

export function useDirectoryFavorites(enabled = true) {
  const [saved, setSaved] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setSaved(readBookPreference('multiplayer-favorites', [], stringArray));
    refresh();
    window.addEventListener(BOOK_PREFERENCES_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(BOOK_PREFERENCES_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [enabled]);
  return saved;
}

export function BookProductMenu<Product extends ProductId>({products,value,assetUrl,onChange,trigger}:{
  products:readonly Product[];
  value:Product | '';
  assetUrl(path:string):string;
  onChange(product:Product):void;
  trigger:ReactElement;
}) {
  const {t}=useLocale();
  const [open,setOpen] = useState(false);
  const [folded,setFolded] = useState<Record<string,boolean>>({});
  const groups = useMemo(() => groupMultiplayerWorks(createLibraryProducts(products,assetUrl,id=>`?game=${id}`)
    .sort(compareWorkNumbers)),[products,assetUrl]);
  const menu = useRef<HTMLDivElement>(null);
  return <Popover open={open} onOpenChange={setOpen} onOpenChangeComplete={visible => {if (!visible) setFolded({});}}>
    <PopoverTrigger render={trigger} onKeyDown={event => {
      if (event.key !== 'ArrowDown' || open) return;
      event.preventDefault();
      event.currentTarget.click();
    }}/>
    <PopoverContent ref={menu} aria-label={t('lobby.game')} className="book-product-menu ui-dropdown-motion"
      collisionAvoidance={{fallbackAxisSide:'none'}}
      initialFocus={() => menu.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? menu.current?.querySelector('button')}
      onKeyDown={navigateBookGroups}>
      <BookGameGroups interactive groups={groups.map(({id,products}) => ({
        id, products, label:t(multiplayerGroupLabelKey(id)), icon:groupIcons[id], count:products.length,
        expanded:!folded[id], onExpand:expanded => setFolded(previous => ({...previous,[id]:!expanded})),
      }))} gameAction={work => ({
        label:work.title, selected:work.id === value, onClick:() => {
          const product = products.find(id => id === work.id);
          if (product) {setOpen(false); onChange(product);}
        },
      })}/>
    </PopoverContent>
  </Popover>;
}

export function BookDirectoryGames({products,selectedProduct,viewingProduct,productFilters,onProductFiltersChange,onSelect,interactive=true,favoriteProducts,onFavoriteProductsChange,roomCounts,search,beforeGameChange}:{
  products:readonly LibraryProduct[];selectedProduct?:string;productFilters?:readonly string[];
  viewingProduct?:string;onProductFiltersChange?(products:string[]):void;onSelect(id:string):void;interactive?:boolean;
  favoriteProducts?:readonly string[];onFavoriteProductsChange?(products:string[]):void;
  roomCounts?:RoomCounts;
  search?: ComponentProps<typeof BookGameRail>['search'];
  beforeGameChange?(reason:'filter'|'favorite'):void;
}) {
  const {t}=useLocale();
  const [localFilters,setLocalFilters]=useState<string[]>([]);
  const savedFavorites = useDirectoryFavorites(favoriteProducts === undefined);
  const [expanded,setExpanded]=useBookDisclosures('multiplayer-disclosures', defaultDisclosures, interactive);
  const favorites=favoriteProducts??savedFavorites;
  const favoriteKey=JSON.stringify([...favorites].sort());
  const sidebarMotion=useListLayoutMotion<HTMLElement>('[data-lobby-rail-product]',favoriteKey,'slide');
  const filters=productFilters??localFilters,viewProduct=viewingProduct??selectedProduct??'';
  const selected = useMemo(() => filters.length ? filters : viewProduct ? [viewProduct] : [], [filters, viewProduct]);
  // Another click can arrive before navigation renders the updated list.
  const latest = useRef(selected);
  useLayoutEffect(() => {latest.current = selected;}, [selected]);
  const change=(ids:string[])=>{
    latest.current = ids;
    beforeGameChange?.('filter');
    if(onProductFiltersChange)onProductFiltersChange(ids);
    else {setLocalFilters(ids);if(viewProduct)onSelect('');}
  };
  const toggle = (id:string) => {
    const ids = latest.current;
    change(ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]);
  };
  const selectOnly=(id:string)=>change([id]);
  const reset=()=>change([]);
  const favorite=(id:string)=>{
    sidebarMotion.capture();
    beforeGameChange?.('favorite');
    if(favoriteProducts!==undefined){onFavoriteProductsChange?.(favorites.includes(id)?favorites.filter(value=>value!==id):[...favorites,id]);return;}
    const latest=readBookPreference('multiplayer-favorites',[],stringArray);
    writeBookPreference('multiplayer-favorites',latest.includes(id)?latest.filter(value=>value!==id):[...latest,id]);
  };
  const visible=orderedDirectoryGames(products, favorites);
  const groupLabel=(id:MultiplayerGroup)=>t(multiplayerGroupLabelKey(id));
  const railGroups: BookRailGroup<MultiplayerGroup | 'all'>[] = [
    {id:'all', label:t('directory.allGames'), icon:LayoutGrid, count:visible.length,
      selected:!selected.length, onSelect:reset},
    ...groupMultiplayerWorks(visible, {reserveDoujin:true}).map(({id, products}) => ({
      id, label:groupLabel(id), icon:groupIcons[id], count:products.length, products,
      expanded:expanded[id] ?? true,
      onExpand:products.length ? (open:boolean) => setExpanded(id,open,true) : undefined,
    })),
  ];
  return <BookGameRail railRef={sidebarMotion.ref} label={t('directory.gameFilter')} className="lobby-game-sidebar"
    search={search} groups={railGroups} interactive={interactive}
    favorite={{ids:favorites, onToggle:favorite}}
    onGamesPointerDown={interactive ? event => startLobbySelection(event, latest.current, change) : undefined}
    gameAction={product => ({
      label:t('directory.viewGame',{game:product.title}), selected:selected.includes(product.id),
      roomCount: roomCounts?.get(product.id),
      onClick:event => {
        if (event.ctrlKey || event.metaKey) toggle(product.id);
        else selectOnly(product.id);
      },
    })}/>;
}
