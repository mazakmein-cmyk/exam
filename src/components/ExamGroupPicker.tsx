import * as React from "react"
import { ArrowLeft, Check, ChevronRight, ChevronsUpDown, Minus } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import {
    type GroupPickerSelection,
    type GroupSelectionState,
    type PickerGroup,
    groupSelectionState,
    matchesPickerSearch,
    pickerTriggerLabel,
    searchPickerGroups,
    toggleCategorySelection,
    toggleGroupSelection,
} from "@/lib/libraryGroupFilter"

export type { GroupPickerSelection, PickerGroup } from "@/lib/libraryGroupFilter"

type Props = {
    /** Built by buildPickerGroups: admin order, published counts. */
    groups: PickerGroup[]
    selectedGroups: string[]
    selectedCategories: string[]
    onChange: (next: GroupPickerSelection) => void
    placeholder?: string
}

/**
 * Two-level filter for the exam library: exam groups first ("Engineering",
 * "SSC" …), and the categories inside one group a chevron away.
 *
 * A row's tick and its chevron do different things on purpose. Ticking a
 * group is the common case (an aspirant wants every engineering paper) and
 * takes one tap; narrowing to "JEE Main" is the drill-down. All the selection
 * rules (group vs its own categories, collapsing a fully ticked group back
 * into its slug) live in libraryGroupFilter.ts, so this file only draws them.
 */
export function ExamGroupPicker({
    groups,
    selectedGroups,
    selectedCategories,
    onChange,
    placeholder = "Filter by exam group",
}: Props) {
    const [open, setOpen] = React.useState(false)
    const [search, setSearch] = React.useState("")
    // The slug of the group drilled into; null is the group list.
    const [drilled, setDrilled] = React.useState<string | null>(null)
    // The highlighted row's cmdk value, held here so a change of level can
    // say where the highlight lands. Left to itself, cmdk keeps pointing at
    // the row that was highlighted when its level unmounted: after a drill-in
    // nothing was highlighted, so Enter did nothing and the first Down only
    // reached "All <group>". "" hands the choice back to cmdk, which then
    // highlights the first row.
    const [active, setActive] = React.useState("")
    const inputRef = React.useRef<HTMLInputElement>(null)

    const selection = React.useMemo<GroupPickerSelection>(
        () => ({ groups: selectedGroups, categories: selectedCategories }),
        [selectedGroups, selectedCategories]
    )
    // If the drilled-into group leaves the options (its only row was a selected
    // category with no paper behind it, and that was just unticked), the
    // picker falls back to the group list rather than an empty level.
    const current = drilled ? groups.find((entry) => entry.group.slug === drilled) ?? null : null
    const label = pickerTriggerLabel(groups, selection)
    const hits = React.useMemo(
        () => (current ? [] : searchPickerGroups(groups, search)),
        [current, groups, search]
    )

    // Every opening starts at the group list with an empty search. Reset on
    // the way in rather than out, so the closing fade does not flash level one.
    const handleOpenChange = (next: boolean) => {
        if (next) {
            setDrilled(null)
            setSearch("")
            setActive("")
        }
        setOpen(next)
    }

    // The chevron or back arrow that was pressed unmounts with the level it
    // was on. Focus goes back to the search box, which survives the switch,
    // so the arrow keys keep working without a second click.
    const drillInto = (slug: string) => {
        setDrilled(slug)
        setSearch("")
        // Lands on the new level's first row, "All <group>".
        setActive("")
        inputRef.current?.focus()
    }
    const backToGroups = () => {
        // Back on the row that was opened, the way a folder list goes up.
        setActive(current ? `group:${current.group.slug}` : "")
        setDrilled(null)
        setSearch("")
        inputRef.current?.focus()
    }

    // cmdk owns Up/Down/Enter. Right steps into the highlighted group (only
    // with the caret at the end, so it never steals a caret move); Left or
    // Backspace in an empty search box step back out. Only for keys from the
    // search box or the list itself (a click on a row leaves focus on the
    // list), never from a focused chevron or back arrow.
    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        const input = inputRef.current
        const fromInput = input !== null && event.target === input
        if (!fromInput && event.target !== event.currentTarget) return
        const caretAtEnd =
            !fromInput || (input.selectionStart === input.value.length && input.selectionEnd === input.value.length)
        if (!current && event.key === "ArrowRight" && caretAtEnd) {
            const row = event.currentTarget.querySelector<HTMLElement>('[cmdk-item][aria-selected="true"]')
            const slug = row?.getAttribute("data-drill")
            if (slug) {
                event.preventDefault()
                drillInto(slug)
            }
        } else if (current && search === "" && (event.key === "ArrowLeft" || event.key === "Backspace")) {
            event.preventDefault()
            backToGroups()
        }
    }

    // cmdk turns Enter anywhere inside it into "select the highlighted row".
    // On a focused chevron or back arrow, Enter and Space must press THAT
    // button instead, so they stop here and the browser's own click runs.
    const keepKeysOnButton = (event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation()
    }

    const toggleGroup = (entry: PickerGroup) => onChange(toggleGroupSelection(entry, selection))
    const toggleCategory = (entry: PickerGroup, value: string) =>
        onChange(toggleCategorySelection(entry, value, selection))

    const categoryRow = (entry: PickerGroup, value: string, text: string, count: number, nested: boolean) => {
        // While the whole group is selected every category in it is included,
        // so each one reads as ticked, and a click on it is an untick.
        const checked = selection.groups.includes(entry.group.slug) || selection.categories.includes(value)
        return (
            <CommandItem
                key={`${entry.group.id}:${value}`}
                value={`category:${entry.group.slug}:${value}`}
                aria-checked={checked}
                onSelect={() => toggleCategory(entry, value)}
                className={cn(nested && "pl-8")}
            >
                <Check className={cn("mr-2 h-4 w-4 shrink-0", checked ? "opacity-100" : "opacity-0")} />
                <span className="min-w-0 flex-1 truncate">{text}</span>
                <span className="pl-3 text-xs tabular-nums text-muted-foreground">{count}</span>
            </CommandItem>
        )
    }

    const currentState = current ? groupSelectionState(current, selection) : "none"
    const currentCategories = current
        ? current.categories.filter((category) => matchesPickerSearch(category.label, search))
        : []

    return (
        <Popover open={open} onOpenChange={handleOpenChange}>
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className="w-full justify-between min-w-[200px] font-normal"
                >
                    {/* Same one-line rule as MultiSelectDropdown: one choice reads
                        as its name, two or more collapse to a count. */}
                    {label.kind === "placeholder" ? (
                        <span className="truncate text-muted-foreground">{placeholder}</span>
                    ) : label.kind === "one" ? (
                        <span className="truncate">{label.text}</span>
                    ) : (
                        <Badge variant="secondary" className="font-normal">
                            {label.count} selected
                        </Badge>
                    )}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            {/* w-72 on a desktop; on a 320px phone the max-width and the
                collision padding keep it inside the screen with a 16px gutter. */}
            <PopoverContent className="w-72 max-w-[calc(100vw-2rem)] p-0" align="start" collisionPadding={16}>
                <Command shouldFilter={false} value={active} onValueChange={setActive} onKeyDown={handleKeyDown}>
                    {current && (
                        <div className="flex items-center gap-1 border-b px-1 py-1">
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0"
                                aria-label="Back to exam groups"
                                onClick={backToGroups}
                                onKeyDown={keepKeysOnButton}
                            >
                                <ArrowLeft className="h-4 w-4" />
                            </Button>
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{current.group.name}</span>
                        </div>
                    )}
                    <CommandInput
                        ref={inputRef}
                        placeholder={current ? `Search in ${current.group.name}...` : "Search exams..."}
                        value={search}
                        onValueChange={setSearch}
                    />
                    <CommandList>
                        <CommandEmpty>No group or category found.</CommandEmpty>
                        {current ? (
                            <CommandGroup>
                                <CommandItem
                                    value={`all:${current.group.slug}`}
                                    aria-checked={currentState === "all" ? true : currentState === "some" ? "mixed" : false}
                                    onSelect={() => toggleGroup(current)}
                                >
                                    <GroupTick state={currentState} />
                                    <span className="min-w-0 flex-1 truncate font-medium">All {current.group.name}</span>
                                    <span className="pl-3 text-xs tabular-nums text-muted-foreground">{current.count}</span>
                                </CommandItem>
                                {currentCategories.map((category) =>
                                    categoryRow(current, category.value, category.label, category.count, false)
                                )}
                            </CommandGroup>
                        ) : (
                            <CommandGroup>
                                {hits.map(({ entry, categories }) => {
                                    const state = groupSelectionState(entry, selection)
                                    const canDrill = entry.categories.length > 0
                                    return (
                                        <React.Fragment key={entry.group.id}>
                                            <CommandItem
                                                value={`group:${entry.group.slug}`}
                                                data-drill={canDrill ? entry.group.slug : undefined}
                                                aria-checked={state === "all" ? true : state === "some" ? "mixed" : false}
                                                onSelect={() => toggleGroup(entry)}
                                                className={cn(canDrill && "pr-1")}
                                            >
                                                <GroupTick state={state} />
                                                <span className="min-w-0 flex-1 truncate">{entry.group.name}</span>
                                                <span className="pl-3 text-xs tabular-nums text-muted-foreground">{entry.count}</span>
                                                {canDrill && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="-my-1.5 ml-1 h-8 w-8 shrink-0 text-muted-foreground hover:bg-background hover:text-foreground"
                                                        aria-label={`Show categories in ${entry.group.name}`}
                                                        title={`Show categories in ${entry.group.name}`}
                                                        onClick={(event) => {
                                                            // The row's own click is the tick; this one only opens it.
                                                            event.stopPropagation()
                                                            drillInto(entry.group.slug)
                                                        }}
                                                        onKeyDown={keepKeysOnButton}
                                                    >
                                                        <ChevronRight className="h-4 w-4" />
                                                    </Button>
                                                )}
                                            </CommandItem>
                                            {categories.map((category) =>
                                                categoryRow(entry, category.value, category.label, category.count, true)
                                            )}
                                        </React.Fragment>
                                    )
                                })}
                            </CommandGroup>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    )
}

/** Ticked, partly ticked (some of its categories), or blank but still taking the space. */
function GroupTick({ state }: { state: GroupSelectionState }) {
    if (state === "some") return <Minus className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
    return (
        <Check
            className={cn("mr-2 h-4 w-4 shrink-0", state === "all" ? "opacity-100" : "opacity-0")}
            aria-hidden="true"
        />
    )
}
